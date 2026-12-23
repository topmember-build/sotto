// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

/// @title NaiveRFQ
/// @notice Benchmark baseline for Leak Lens. This contract is deliberately public:
///         it stores and emits the budget, the scoring weights and every bid in
///         plaintext. It exists to show what the same auction leaks without Sotto.
///         Do not use it for anything real.
contract NaiveRFQ {
    uint8 public constant MAX_BIDS = 6;
    uint8 public constant NO_WINNER = type(uint8).max;

    struct Bid {
        address seller;
        uint64 price;
        uint64 deliveryDays;
    }

    struct Rfq {
        address buyer;
        uint64 budget;
        uint64 wPrice;
        uint64 wSpeed;
        uint64 deadline;
        uint8 bidCount;
        bool closed;
        uint8 winnerIndex;
        address winner;
        uint64 winningPrice;
    }

    uint256 public rfqCount;
    mapping(uint256 => Rfq) private _rfqs;
    mapping(uint256 => Bid[]) private _bids;

    event RfqCreated(uint256 indexed id, address indexed buyer, uint64 budget, uint64 wPrice, uint64 wSpeed, uint64 deadline);
    event BidSubmitted(uint256 indexed id, uint8 indexed idx, address indexed seller, uint64 price, uint64 deliveryDays);
    event RfqRevealed(uint256 indexed id, address indexed winner, uint8 winnerIndex, uint64 winningPrice);

    error RfqNotFound();
    error DeadlinePassed();
    error DeadlineNotReached();
    error AuctionFull();
    error AlreadyBid();
    error BuyerCannotBid();
    error AlreadyClosed();
    error NoBids();

    function createRfq(uint64 budget, uint64 wPrice, uint64 wSpeed, uint64 deadline) external returns (uint256 id) {
        if (deadline <= block.timestamp) revert DeadlinePassed();
        id = rfqCount++;
        Rfq storage r = _rfqs[id];
        r.buyer = msg.sender;
        r.budget = budget;
        r.wPrice = wPrice;
        r.wSpeed = wSpeed;
        r.deadline = deadline;
        emit RfqCreated(id, msg.sender, budget, wPrice, wSpeed, deadline);
    }

    function submitBid(uint256 id, uint64 price, uint64 deliveryDays) external {
        if (id >= rfqCount) revert RfqNotFound();
        Rfq storage r = _rfqs[id];
        if (r.closed) revert AlreadyClosed();
        if (block.timestamp >= r.deadline) revert DeadlinePassed();
        if (r.bidCount >= MAX_BIDS) revert AuctionFull();
        if (msg.sender == r.buyer) revert BuyerCannotBid();
        Bid[] storage bids = _bids[id];
        for (uint256 i = 0; i < bids.length; ++i) {
            if (bids[i].seller == msg.sender) revert AlreadyBid();
        }
        bids.push(Bid(msg.sender, price, deliveryDays));
        uint8 idx = r.bidCount;
        r.bidCount = idx + 1;
        emit BidSubmitted(id, idx, msg.sender, price, deliveryDays);
    }

    function close(uint256 id) external {
        if (id >= rfqCount) revert RfqNotFound();
        Rfq storage r = _rfqs[id];
        if (r.closed) revert AlreadyClosed();
        if (block.timestamp < r.deadline) revert DeadlineNotReached();
        if (r.bidCount == 0) revert NoBids();
        r.closed = true;

        Bid[] storage bids = _bids[id];
        uint256 bestScore = type(uint256).max;
        uint8 winnerIdx = NO_WINNER;
        for (uint256 i = 0; i < bids.length; ++i) {
            Bid storage b = bids[i];
            if (b.price == 0 || b.deliveryDays == 0 || b.price > r.budget) continue;
            uint256 score = uint256(r.wPrice) * uint256(b.price) + uint256(r.wSpeed) * uint256(b.deliveryDays);
            if (score < bestScore) {
                bestScore = score;
                winnerIdx = uint8(i);
            }
        }

        r.winnerIndex = winnerIdx;
        if (winnerIdx != NO_WINNER) {
            r.winner = bids[winnerIdx].seller;
            r.winningPrice = bids[winnerIdx].price;
        }
        emit RfqRevealed(id, r.winner, winnerIdx, r.winningPrice);
    }

    function getRfq(uint256 id) external view returns (Rfq memory) {
        if (id >= rfqCount) revert RfqNotFound();
        return _rfqs[id];
    }

    function getBid(uint256 id, uint8 idx) external view returns (Bid memory) {
        if (id >= rfqCount) revert RfqNotFound();
        return _bids[id][idx];
    }
}
