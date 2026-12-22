// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @notice The ERC-7984 subset SottoEscrow uses (cUSDCMock on BSC testnet).
interface IConfidentialERC20 {
    function confidentialTransfer(address to, euint64 amount) external returns (euint64);

    function confidentialTransferFrom(address from, address to, euint64 amount) external returns (euint64);
}

/// @title SottoEscrow
/// @notice The encrypted vault behind Sotto's RFQs.
///
/// Every RFQ is funded at creation: the buyer's encrypted budget ciphertext is
/// pulled into this contract and becomes the very same ciphertext the auction
/// compares bids against. The escrow never learns the amount. It publishes one
/// encrypted bit (`fundingOk`, 1 iff the full budget moved), which the KMS
/// attests through SottoRFQ before bidding opens.
///
/// On reveal, SottoRFQ tells the escrow who won and hands it the winning-price
/// ciphertext:
///   - a winner exists: pay the winner the winning price and refund the buyer
///     the encrypted change (budget - price; non-negative by the auction's
///     encrypted budget gate);
///   - no winner: refund the buyer the full budget.
///
/// Only the RFQ contract may move funds, and only after a KMS-verified reveal.
/// The platform owner has no path to the money and no path to the numbers.
contract SottoEscrow is ZamaMultiChainConfig {
    enum DepositState {
        None,
        Pending,
        Funded,
        Unfunded,
        Settled
    }

    struct Deposit {
        address buyer;
        euint64 amount;
        ebool fundingOk;
        DepositState state;
    }

    IConfidentialERC20 public immutable token;
    address public immutable rfq;

    mapping(uint256 => Deposit) private _deposits;

    event Deposited(uint256 indexed rfqId, address indexed buyer);
    event FundingResolved(uint256 indexed rfqId, bool funded);
    event WinnerPaid(uint256 indexed rfqId, address indexed winner);
    event BuyerRefunded(uint256 indexed rfqId, address indexed buyer);

    error OnlyRfq();
    error DepositExists();
    error NoDeposit();
    error FundingPending();
    error FundingAlreadyResolved();
    error NotFunded();
    error AlreadySettled();

    modifier onlyRfq() {
        if (msg.sender != rfq) revert OnlyRfq();
        _;
    }

    constructor(IConfidentialERC20 token_, address rfq_) {
        token = token_;
        rfq = rfq_;
    }

    // ─────────────────────────────────────────────────────────────────────
    // Funding
    // ─────────────────────────────────────────────────────────────────────

    /// @notice Pull the buyer's encrypted budget into escrow and publish the funding bit.
    /// @dev SottoRFQ has already granted this contract persistent ACL on `amount`,
    ///      and the buyer has set this escrow as an ERC-7984 operator.
    function deposit(uint256 rfqId, address buyer, euint64 amount) external onlyRfq {
        Deposit storage d = _deposits[rfqId];
        if (d.state != DepositState.None) revert DepositExists();

        // Effects before the external token call: a re-entrant deposit for the same RFQ
        // would see Pending and revert, and a revert of the call rolls this state back.
        d.buyer = buyer;
        d.amount = amount;
        d.state = DepositState.Pending;

        // The token computes on `amount` while moving it. Lend it transient ACL.
        FHE.allowTransient(amount, address(token));
        euint64 transferred = token.confidentialTransferFrom(buyer, address(this), amount);

        // ERC-7984 safe-math moves either the full amount or 0, never a partial amount.
        ebool ok = FHE.eq(transferred, amount);
        FHE.allowThis(ok);
        FHE.makePubliclyDecryptable(ok);
        d.fundingOk = ok;

        emit Deposited(rfqId, buyer);
    }

    /// @notice Record the KMS-attested funding result. Only SottoRFQ can call this,
    ///         and only after verifying the decryption proof on-chain.
    function markFunding(uint256 rfqId, bool ok) external onlyRfq {
        Deposit storage d = _deposits[rfqId];
        if (d.state == DepositState.None) revert NoDeposit();
        if (d.state != DepositState.Pending) revert FundingAlreadyResolved();
        d.state = ok ? DepositState.Funded : DepositState.Unfunded;
        emit FundingResolved(rfqId, ok);
    }

    // ─────────────────────────────────────────────────────────────────────
    // Settlement
    // ─────────────────────────────────────────────────────────────────────

    /// @notice Pay the winner the winning price and refund the buyer the encrypted change.
    /// @param winningPrice the winning bid's price ciphertext, ACL-allowed to this contract by SottoRFQ.
    function settle(uint256 rfqId, address winner, euint64 winningPrice) external onlyRfq {
        Deposit storage d = _deposits[rfqId];
        _requireFunded(d);
        d.state = DepositState.Settled;

        _confidentialTransfer(winner, winningPrice);

        // change = escrowed budget - winning price. The auction's encrypted budget
        // gate guarantees price <= budget for every winner, so this cannot underflow.
        euint64 change = FHE.sub(d.amount, winningPrice);
        FHE.allowThis(change);
        _confidentialTransfer(d.buyer, change);

        emit WinnerPaid(rfqId, winner);
    }

    /// @notice Refund the full escrowed budget to the buyer (no eligible bid / empty RFQ).
    function refund(uint256 rfqId) external onlyRfq {
        Deposit storage d = _deposits[rfqId];
        _requireFunded(d);
        d.state = DepositState.Settled;

        _confidentialTransfer(d.buyer, d.amount);

        emit BuyerRefunded(rfqId, d.buyer);
    }

    // ─────────────────────────────────────────────────────────────────────
    // Views
    // ─────────────────────────────────────────────────────────────────────

    function getDeposit(uint256 rfqId)
        external
        view
        returns (address buyer, bytes32 amountHandle, bytes32 fundingOkHandle, uint8 state)
    {
        Deposit storage d = _deposits[rfqId];
        return (d.buyer, FHE.toBytes32(d.amount), FHE.toBytes32(d.fundingOk), uint8(d.state));
    }

    function fundingHandle(uint256 rfqId) external view returns (bytes32) {
        return FHE.toBytes32(_deposits[rfqId].fundingOk);
    }

    // ─────────────────────────────────────────────────────────────────────
    // Internals
    // ─────────────────────────────────────────────────────────────────────

    function _requireFunded(Deposit storage d) private view {
        if (d.state == DepositState.None) revert NoDeposit();
        if (d.state == DepositState.Pending) revert FundingPending();
        if (d.state == DepositState.Unfunded) revert NotFunded();
        if (d.state == DepositState.Settled) revert AlreadySettled();
    }

    /// @dev Hand the token transient ACL on the ciphertext so it can compute while moving it.
    function _confidentialTransfer(address to, euint64 amount) private {
        FHE.allowTransient(amount, address(token));
        token.confidentialTransfer(to, amount);
    }
}
