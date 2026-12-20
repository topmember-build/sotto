// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title MockConfidentialUSD
/// @notice Test-only ERC-7984 token that mirrors the OpenZeppelin Confidential Contracts
///         semantics implemented by the live cUSDCMock wrapper on BSC testnet:
///  - balances and total supply are euint64 ciphertexts;
///  - transfers use safe-math (`FHESafeMath`): insufficient balance moves 0, never reverts;
///  - operators can move funds via `confidentialTransferFrom`;
///  - `mint` is a plaintext test faucet (the real USDCMock.mint is open too, then wrapped).
///
/// Do not deploy to mainnet.
contract MockConfidentialUSD is ZamaMultiChainConfig {
    string public constant name = "Mock Confidential USDC";
    string public constant symbol = "mcUSDC";
    uint8 public constant decimals = 6;

    mapping(address => euint64) private _balances;
    mapping(address => mapping(address => uint48)) private _operators;
    euint64 private _totalSupply;

    event ConfidentialTransfer(address indexed from, address indexed to, euint64 indexed amount);
    event OperatorSet(address indexed holder, address indexed operator, uint48 until);

    error ERC7984UnauthorizedUseOfEncryptedAmount(euint64 amount, address user);
    error ERC7984UnauthorizedSpender(address holder, address spender);
    error ERC7984InvalidSender();
    error ERC7984InvalidReceiver();

    // ── views ───────────────────────────────────────────────────────────────

    function confidentialTotalSupply() public view returns (euint64) {
        return _totalSupply;
    }

    function confidentialBalanceOf(address account) public view returns (euint64) {
        return _balances[account];
    }

    function isOperator(address holder, address spender) public view returns (bool) {
        return holder == spender || block.timestamp <= _operators[holder][spender];
    }

    // ── operator ────────────────────────────────────────────────────────────

    function setOperator(address operator, uint48 until) public {
        _operators[msg.sender][operator] = until;
        emit OperatorSet(msg.sender, operator, until);
    }

    // ── test faucet ─────────────────────────────────────────────────────────

    /// @notice Mints a cleartext amount as a trivial ciphertext. Test-only.
    function mint(address to, uint64 amount) public returns (euint64) {
        return _mint(to, FHE.asEuint64(amount));
    }

    /// @notice Test-only: grant `observer` ACL access to `holder`'s current balance
    ///         ciphertext, so tests can read the escrow contract's own balance.
    ///         Never present on the real cUSDCMock.
    function exposeBalance(address holder, address observer) external {
        FHE.allow(_balances[holder], observer);
    }

    // ── ERC-7984 transfers ──────────────────────────────────────────────────

    /// @notice Transfer an already-encrypted amount the caller is allowed to use.
    /// @dev The token must also hold (at least transient) ACL on `amount`, exactly like
    ///      the live cUSDCMock; callers lend it with `FHE.allowTransient(amount, token)`.
    function confidentialTransfer(address to, euint64 amount) public returns (euint64) {
        require(FHE.isAllowed(amount, msg.sender), ERC7984UnauthorizedUseOfEncryptedAmount(amount, msg.sender));
        return _transfer(msg.sender, to, amount);
    }

    /// @notice Transfer an encrypted amount supplied with an input proof.
    function confidentialTransfer(
        address to,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof
    ) public returns (euint64) {
        return _transfer(msg.sender, to, FHE.fromExternal(encryptedAmount, inputProof));
    }

    /// @notice Operator transfer of an already-encrypted amount.
    function confidentialTransferFrom(address from, address to, euint64 amount) public returns (euint64) {
        require(FHE.isAllowed(amount, msg.sender), ERC7984UnauthorizedUseOfEncryptedAmount(amount, msg.sender));
        require(isOperator(from, msg.sender), ERC7984UnauthorizedSpender(from, msg.sender));
        euint64 transferred = _transfer(from, to, amount);
        FHE.allowTransient(transferred, msg.sender);
        return transferred;
    }

    // ── internals (semantics copied from OpenZeppelin ERC7984 + FHESafeMath) ──

    function _transfer(address from, address to, euint64 amount) internal returns (euint64) {
        if (from == address(0)) revert ERC7984InvalidSender();
        if (to == address(0)) revert ERC7984InvalidReceiver();
        return _update(from, to, amount);
    }

    function _mint(address to, euint64 amount) internal returns (euint64) {
        if (to == address(0)) revert ERC7984InvalidReceiver();
        return _update(address(0), to, amount);
    }

    function _update(address from, address to, euint64 amount) internal returns (euint64 transferred) {
        ebool success;
        euint64 ptr;

        if (from == address(0)) {
            (success, ptr) = _tryIncrease(_totalSupply, amount);
            FHE.allowThis(ptr);
            _totalSupply = ptr;
        } else {
            euint64 fromBalance = _balances[from];
            (success, ptr) = _tryDecrease(fromBalance, amount);
            FHE.allowThis(ptr);
            FHE.allow(ptr, from);
            _balances[from] = ptr;
        }

        transferred = FHE.select(success, amount, FHE.asEuint64(0));

        if (to == address(0)) {
            ptr = FHE.sub(_totalSupply, transferred);
            FHE.allowThis(ptr);
            _totalSupply = ptr;
        } else {
            ptr = FHE.add(_balances[to], transferred);
            FHE.allowThis(ptr);
            FHE.allow(ptr, to);
            _balances[to] = ptr;
        }

        if (from != address(0)) FHE.allow(transferred, from);
        if (to != address(0)) FHE.allow(transferred, to);
        FHE.allowThis(transferred);

        emit ConfidentialTransfer(from, to, transferred);
    }

    function _tryIncrease(euint64 oldValue, euint64 delta) internal returns (ebool success, euint64 updated) {
        if (!FHE.isInitialized(oldValue)) {
            return (FHE.asEbool(true), delta);
        }
        euint64 newValue = FHE.add(oldValue, delta);
        success = FHE.ge(newValue, oldValue);
        updated = FHE.select(success, newValue, oldValue);
    }

    function _tryDecrease(euint64 oldValue, euint64 delta) internal returns (ebool success, euint64 updated) {
        if (!FHE.isInitialized(oldValue)) {
            if (!FHE.isInitialized(delta)) {
                return (FHE.asEbool(true), oldValue);
            }
            return (FHE.eq(delta, 0), FHE.asEuint64(0));
        }
        success = FHE.ge(oldValue, delta);
        updated = FHE.select(success, FHE.sub(oldValue, delta), oldValue);
    }
}
