// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint8, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

import {IConfidentialERC20, SottoEscrow} from "./SottoEscrow.sol";

/// @title SottoRFQ
/// @notice Sealed-bid procurement on BNB Chain, computed under FHE.
///
/// A buyer posts a funded job with an encrypted budget and encrypted scoring
/// weights. The budget ciphertext is pulled into SottoEscrow at creation; the
/// KMS then attests one bit (whether the full budget is escrowed) before
/// bidding opens. Sellers submit encrypted price + delivery time. `close()`
/// scores every bid homomorphically, enforces the budget as an encrypted
/// comparison, and selects the winner. Only the winner's *index* is ever made
/// publicly decryptable. `finalizeReveal` verifies the KMS proof on-chain and
/// settles atomically: the escrow pays the winning price to the winner and
/// refunds the encrypted change to the buyer. Losing bids stay encrypted,
/// readable by no one except the seller who wrote them; the winning amount is
/// readable only by the buyer and the winning seller.
///
/// Design constraints from FHEVM 0.14.9 on BSC testnet:
///  - 20,000,000 HCU per tx, 5,000,000 HCU depth. A bid costs ~1.78M HCU, hence MAX_BIDS = 6.
///  - No data-dependent control flow: the loop has a fixed bound and uses FHE.select.
///  - Same-type operands for FHE ops: everything is euint64 (weights and days are scaled in the UI).
contract SottoRFQ is ZamaMultiChainConfig {
    uint8 public constant MAX_BIDS = 6;
    uint8 public constant NO_WINNER = type(uint8).max;

    /// @notice Input bounds that keep the encrypted score inside euint64.
    ///         Worst case: MAX_WEIGHT * MAX_PRICE + MAX_WEIGHT * MAX_DAYS
    ///         = 10,000 * 1e15 + 10,000 * 36,500 = 1.0000000365e19 < type(uint64).max,
    ///         so neither product nor the sum can wrap. Weights are in [0, MAX_WEIGHT];
    ///         price is in [1, MAX_PRICE] (6-decimal units); deliveryDays is in [1, MAX_DAYS].
    ///         Out-of-range inputs are accepted by the transaction but can never win:
    ///         `close()` gates every bid on these encrypted checks, so an invalid RFQ or
    ///         bid resolves to NO_WINNER and the buyer is refunded in full.
    uint64 public constant MAX_WEIGHT = 10_000;
    uint64 public constant MAX_PRICE = 1_000_000_000_000_000; // 1e15 units = 1B tokens at 6 decimals
    uint64 public constant MAX_DAYS = 36_500; // 100 years

    /// @notice Lifecycle of the encrypted proof-of-funds that gates bidding.
    enum Funding {
        Pending,
        Funded,
        Unfunded
    }

    struct Bid {
        address seller;
        euint64 price;
        euint64 deliveryDays;
        ebool eligible; // encrypted range check computed at submit time
    }

    struct Rfq {
        address buyer;
        euint64 budget;
        euint64 wPrice;
        euint64 wSpeed;
        euint64 bestScore;
        euint8 winnerIdx;
        ebool paramsOk; // encrypted weight range check computed at creation
        uint64 deadline;
        uint8 bidCount;
        Funding funding;
        bool closed;
        bool revealed;
        uint8 winnerIndex;
        address winner;
    }

    struct RfqView {
        address buyer;
        uint64 deadline;
        uint8 bidCount;
        bool closed;
        bool revealed;
        uint8 winnerIndex;
        address winner;
        uint8 funding;
        bytes32 budgetHandle;
        bytes32 wPriceHandle;
        bytes32 wSpeedHandle;
        bytes32 winnerIdxHandle;
        bytes32 fundingOkHandle;
    }

    /// @notice The platform operator. Has no special decryption rights. That is the point.
    address public immutable owner;

    /// @notice The confidential settlement asset (cUSDCMock on BSC testnet).
    IConfidentialERC20 public immutable token;

    /// @notice The encrypted vault that holds every RFQ's budget until reveal.
    SottoEscrow public immutable escrow;

    uint256 public rfqCount;
    mapping(uint256 => Rfq) private _rfqs;
    mapping(uint256 => Bid[]) private _bids;

    event RfqCreated(uint256 indexed id, address indexed buyer, uint64 deadline);
    event RfqFunded(uint256 indexed id);
    event RfqUnfunded(uint256 indexed id);
    event BidSubmitted(uint256 indexed id, uint8 indexed idx, address indexed seller);
    event RfqClosed(uint256 indexed id, bytes32 winnerIdxHandle);
    event RfqRevealed(uint256 indexed id, address indexed winner, uint8 winnerIndex);

    error NotBuyer();
    error RfqNotFound();
    error DeadlinePassed();
    error DeadlineNotReached();
    error RfqNotFunded();
    error FundingAlreadyResolved();
    error RfqAlreadyClosed();
    error RfqNotClosed();
    error AlreadyRevealed();
    error AuctionFull();
    error AlreadyBid();
    error BuyerCannotBid();
    error NoBids();
    error HasBids();
    error BadHandles();
    error UnknownWinnerIndex();

    constructor(IConfidentialERC20 token_) {
        owner = msg.sender;
        token = token_;
        escrow = new SottoEscrow(token_, address(this));
    }

    modifier exists(uint256 id) {
        if (id >= rfqCount) revert RfqNotFound();
        _;
    }

    // ─────────────────────────────────────────────────────────────────────
    // Buyer
    // ─────────────────────────────────────────────────────────────────────

    /// @notice Post a funded RFQ. The buyer must hold at least `budget` cUSDCMock
    ///         and have set the escrow as an ERC-7984 operator.
    /// @param encBudget  encrypted budget, 6-decimal token units
    /// @param encWPrice  encrypted weight for price (e.g. 60)
    /// @param encWSpeed  encrypted weight for delivery time (e.g. 40)
    /// @param inputProof one proof covering all three encrypted inputs
    function createRfq(
        externalEuint64 encBudget,
        externalEuint64 encWPrice,
        externalEuint64 encWSpeed,
        bytes calldata inputProof,
        uint64 deadline
    ) external returns (uint256 id) {
        if (deadline <= block.timestamp) revert DeadlinePassed();
        // A real FHEVM input always has a non-zero handle and a non-empty input proof.
        // Without this check `FHE.fromExternal(0, "")` would accept a free plaintext zero.
        if (
            externalEuint64.unwrap(encBudget) == bytes32(0) ||
            externalEuint64.unwrap(encWPrice) == bytes32(0) ||
            externalEuint64.unwrap(encWSpeed) == bytes32(0) ||
            inputProof.length == 0
        ) revert BadHandles();

        euint64 budget = FHE.fromExternal(encBudget, inputProof);
        euint64 wPrice = FHE.fromExternal(encWPrice, inputProof);
        euint64 wSpeed = FHE.fromExternal(encWSpeed, inputProof);

        FHE.allowThis(budget);
        FHE.allowThis(wPrice);
        FHE.allowThis(wSpeed);
        FHE.allow(budget, msg.sender);
        FHE.allow(wPrice, msg.sender);
        FHE.allow(wSpeed, msg.sender);
        // The escrow holds the budget ciphertext and moves it at settlement.
        FHE.allow(budget, address(escrow));

        // Encrypted bound on the weights: keeps wPrice * price + wSpeed * days inside euint64.
        euint64 maxWeight = FHE.asEuint64(MAX_WEIGHT);
        ebool paramsOk = FHE.and(FHE.le(wPrice, maxWeight), FHE.le(wSpeed, maxWeight));
        FHE.allowThis(paramsOk);

        id = rfqCount++;
        Rfq storage r = _rfqs[id];
        r.buyer = msg.sender;
        r.budget = budget;
        r.wPrice = wPrice;
        r.wSpeed = wSpeed;
        r.paramsOk = paramsOk;
        r.deadline = deadline;
        r.funding = Funding.Pending;

        // Pull the buyer's encrypted budget into escrow and publish the encrypted
        // funding bit. Nothing opens for bidding until the KMS attests it.
        escrow.deposit(id, msg.sender, budget);

        emit RfqCreated(id, msg.sender, deadline);
    }

    /// @notice Step 2 of funding, permissionless: verify the KMS proof for the escrow's
    ///         `fundingOk` bit. `true` opens the RFQ for bids; `false` proves the buyer's
    ///         confidential balance was short, so the RFQ is dead (and no funds moved).
    function attestFunding(
        uint256 id,
        bytes32[] calldata handles,
        bytes calldata cleartexts,
        bytes calldata decryptionProof
    ) external exists(id) {
        Rfq storage r = _rfqs[id];
        if (r.funding != Funding.Pending) revert FundingAlreadyResolved();
        if (handles.length != 1 || handles[0] != escrow.fundingHandle(id)) revert BadHandles();

        FHE.checkSignatures(handles, cleartexts, decryptionProof);

        bool ok = abi.decode(cleartexts, (bool));
        r.funding = ok ? Funding.Funded : Funding.Unfunded;
        escrow.markFunding(id, ok);

        if (ok) emit RfqFunded(id);
        else emit RfqUnfunded(id);
    }

    /// @notice Buyer recovers the escrowed budget from a funded RFQ that received no bids.
    function reclaimEmpty(uint256 id) external exists(id) {
        Rfq storage r = _rfqs[id];
        if (msg.sender != r.buyer) revert NotBuyer();
        if (r.funding != Funding.Funded) revert RfqNotFunded();
        if (r.closed) revert RfqAlreadyClosed();
        if (block.timestamp < r.deadline) revert DeadlineNotReached();
        if (r.bidCount != 0) revert HasBids();

        r.closed = true;
        r.revealed = true;
        r.winnerIndex = NO_WINNER;
        r.winner = address(0);

        escrow.refund(id);
        emit RfqRevealed(id, address(0), NO_WINNER);
    }

    // ─────────────────────────────────────────────────────────────────────
    // Sellers
    // ─────────────────────────────────────────────────────────────────────

    function submitBid(
        uint256 id,
        externalEuint64 encPrice,
        externalEuint64 encDeliveryDays,
        bytes calldata inputProof
    ) external exists(id) {
        Rfq storage r = _rfqs[id];
        if (r.funding != Funding.Funded) revert RfqNotFunded();
        if (r.closed) revert RfqAlreadyClosed();
        if (block.timestamp >= r.deadline) revert DeadlinePassed();
        if (r.bidCount >= MAX_BIDS) revert AuctionFull();
        if (msg.sender == r.buyer) revert BuyerCannotBid();

        Bid[] storage bids = _bids[id];
        for (uint256 i = 0; i < bids.length; ++i) {
            if (bids[i].seller == msg.sender) revert AlreadyBid();
        }

        if (
            externalEuint64.unwrap(encPrice) == bytes32(0) ||
            externalEuint64.unwrap(encDeliveryDays) == bytes32(0) ||
            inputProof.length == 0
        ) revert BadHandles();

        euint64 price = FHE.fromExternal(encPrice, inputProof);
        euint64 deliveryDays = FHE.fromExternal(encDeliveryDays, inputProof);

        FHE.allowThis(price);
        FHE.allowThis(deliveryDays);
        FHE.allow(price, msg.sender); // a seller can always read their own bid
        FHE.allow(deliveryDays, msg.sender);

        // Encrypted range check: 1 <= price <= MAX_PRICE and 1 <= deliveryDays <= MAX_DAYS.
        // A zero or absurd bid is stored but can never win, and an out-of-range value
        // can never make the score wrap.
        ebool eligible = _bidEligible(price, deliveryDays);

        bids.push(Bid({seller: msg.sender, price: price, deliveryDays: deliveryDays, eligible: eligible}));
        uint8 idx = r.bidCount;
        r.bidCount = idx + 1;

        emit BidSubmitted(id, idx, msg.sender);
    }

    /// @dev Encrypted eligibility predicate for a bid: 1 <= price <= MAX_PRICE and
    ///      1 <= deliveryDays <= MAX_DAYS. Kept in a helper to stay inside the stack limit.
    function _bidEligible(euint64 price, euint64 deliveryDays) private returns (ebool) {
        euint64 one = FHE.asEuint64(1);
        ebool priceOk = FHE.and(FHE.ge(price, one), FHE.le(price, FHE.asEuint64(MAX_PRICE)));
        ebool daysOk = FHE.and(FHE.ge(deliveryDays, one), FHE.le(deliveryDays, FHE.asEuint64(MAX_DAYS)));
        ebool eligible = FHE.and(priceOk, daysOk);
        FHE.allowThis(eligible);
        return eligible;
    }

    // ─────────────────────────────────────────────────────────────────────
    // Close: encrypted scoring + argmin
    // ─────────────────────────────────────────────────────────────────────

    /// @notice Permissionless after the deadline. Computes the winner under encryption.
    ///         The winning index is made publicly decryptable; call finalizeReveal with the KMS proof.
    function close(uint256 id) external exists(id) {
        Rfq storage r = _rfqs[id];
        if (r.funding != Funding.Funded) revert RfqNotFunded();
        if (r.closed) revert RfqAlreadyClosed();
        if (block.timestamp < r.deadline) revert DeadlineNotReached();
        if (r.bidCount == 0) revert NoBids();

        r.closed = true;

        euint64 bestScore = FHE.asEuint64(type(uint64).max);
        euint8 winnerIdx = FHE.asEuint8(NO_WINNER);
        FHE.allowThis(bestScore);
        FHE.allowThis(winnerIdx);

        Bid[] storage bids = _bids[id];
        ebool paramsOk = r.paramsOk;
        for (uint256 i = 0; i < bids.length; ++i) {
            Bid storage b = bids[i];

            // score = wPrice * price + wSpeed * days   (all encrypted; ranges keep it in euint64)
            euint64 weightedPrice = FHE.mul(r.wPrice, b.price);
            euint64 weightedDays = FHE.mul(r.wSpeed, b.deliveryDays);
            euint64 score = FHE.add(weightedPrice, weightedDays);

            // Eligibility, evaluated on ciphertexts: valid weights, valid bid ranges,
            // and price <= budget. Ineligible bids can never become the winner.
            ebool withinBudget = FHE.le(b.price, r.budget);
            ebool eligible = FHE.and(FHE.and(paramsOk, b.eligible), withinBudget);
            ebool better = FHE.and(eligible, FHE.lt(score, bestScore));

            bestScore = FHE.select(better, score, bestScore);
            winnerIdx = FHE.select(better, FHE.asEuint8(uint8(i)), winnerIdx);

            FHE.allowThis(bestScore);
            FHE.allowThis(winnerIdx);
        }

        r.bestScore = bestScore;
        r.winnerIdx = winnerIdx;
        r.winnerIndex = NO_WINNER;

        // The ONLY value in the whole contract ever made public.
        FHE.makePubliclyDecryptable(winnerIdx);

        emit RfqClosed(id, FHE.toBytes32(winnerIdx));
    }

    /// @notice Step 2 of the reveal: verify the KMS signatures for the winner index,
    ///         store the plaintext winner, grant the winning amount to the buyer, the
    ///         winning seller and the escrow, then settle atomically in the escrow.
    function finalizeReveal(
        uint256 id,
        bytes32[] calldata handles,
        bytes calldata cleartexts,
        bytes calldata decryptionProof
    ) external exists(id) {
        Rfq storage r = _rfqs[id];
        if (!r.closed) revert RfqNotClosed();
        if (r.revealed) revert AlreadyRevealed();
        if (handles.length != 1 || handles[0] != FHE.toBytes32(r.winnerIdx)) revert BadHandles();

        FHE.checkSignatures(handles, cleartexts, decryptionProof);

        uint8 idx = abi.decode(cleartexts, (uint8));

        if (idx == NO_WINNER) {
            r.revealed = true;
            r.winner = address(0);
            escrow.refund(id);
            emit RfqRevealed(id, address(0), NO_WINNER);
            return;
        }
        if (idx >= r.bidCount) revert UnknownWinnerIndex();

        r.revealed = true;
        Bid storage winning = _bids[id][idx];
        r.winnerIndex = idx;
        r.winner = winning.seller;

        FHE.allow(winning.price, r.buyer);
        FHE.allow(winning.price, winning.seller);
        FHE.allow(winning.price, address(escrow));

        // Pay the winning price to the seller and refund the encrypted change to the buyer.
        escrow.settle(id, winning.seller, winning.price);

        emit RfqRevealed(id, winning.seller, idx);
    }

    // ─────────────────────────────────────────────────────────────────────
    // Views
    // ─────────────────────────────────────────────────────────────────────

    function getRfq(uint256 id) external view exists(id) returns (RfqView memory v) {
        Rfq storage r = _rfqs[id];
        v = RfqView({
            buyer: r.buyer,
            deadline: r.deadline,
            bidCount: r.bidCount,
            closed: r.closed,
            revealed: r.revealed,
            winnerIndex: r.winnerIndex,
            winner: r.winner,
            funding: uint8(r.funding),
            budgetHandle: FHE.toBytes32(r.budget),
            wPriceHandle: FHE.toBytes32(r.wPrice),
            wSpeedHandle: FHE.toBytes32(r.wSpeed),
            winnerIdxHandle: FHE.toBytes32(r.winnerIdx),
            fundingOkHandle: escrow.fundingHandle(id)
        });
    }

    function getBid(uint256 id, uint8 idx) external view exists(id) returns (address seller, bytes32 priceHandle, bytes32 deliveryDaysHandle) {
        Bid storage b = _bids[id][idx];
        return (b.seller, FHE.toBytes32(b.price), FHE.toBytes32(b.deliveryDays));
    }

    /// @notice The encrypted handle of the winning amount, or 0 before reveal / if no winner.
    function winnerPriceHandle(uint256 id) external view exists(id) returns (bytes32) {
        Rfq storage r = _rfqs[id];
        if (!r.revealed || r.winner == address(0)) return bytes32(0);
        return FHE.toBytes32(_bids[id][r.winnerIndex].price);
    }

    /// @notice Whether `who` is allowed to decrypt bid `idx`'s price on-chain.
    ///         This is the query behind the "owner is blind" test.
    function isPriceReadable(uint256 id, uint8 idx, address who) external view exists(id) returns (bool) {
        return FHE.isAllowed(_bids[id][idx].price, who);
    }

    function isBudgetReadable(uint256 id, address who) external view exists(id) returns (bool) {
        return FHE.isAllowed(_rfqs[id].budget, who);
    }
}
