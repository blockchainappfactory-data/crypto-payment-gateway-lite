// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IPaymentGateway} from "./interfaces/IPaymentGateway.sol";

/// @title PaymentGateway (pilot)
/// @notice Minimal non-custodial USDT/USDC payment router for self-hosted merchants.
/// @dev Uses SafeERC20 so non-standard ERC-20 tokens like mainnet USDT (which
///      do not return a boolean from `transferFrom`) work safely.
///      Pilot scope only: production features such as fee splits, partial
///      payments, EIP-2612 permits, pause guards, and audits are not included.
contract PaymentGateway is IPaymentGateway, Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    error ZeroAddress();
    error ZeroAmount();
    error EmptyInvoiceId();
    error UnsupportedToken(address token);
    error InvoiceAlreadyPaid(bytes32 invoiceId);

    address public treasury;
    mapping(address => bool) public supportedTokens;
    mapping(bytes32 => PaymentRecord) private _payments;

    constructor(address treasury_, address[] memory initialTokens_, address owner_) Ownable(owner_) {
        if (treasury_ == address(0)) revert ZeroAddress();
        treasury = treasury_;
        emit TreasuryUpdated(address(0), treasury_);

        for (uint256 i = 0; i < initialTokens_.length; ++i) {
            address token = initialTokens_[i];
            if (token == address(0)) revert ZeroAddress();
            supportedTokens[token] = true;
            emit TokenSupportUpdated(token, true);
        }
    }

    /// @inheritdoc IPaymentGateway
    function payInvoice(bytes32 invoiceId, address token, uint256 amount) external nonReentrant {
        if (invoiceId == bytes32(0)) revert EmptyInvoiceId();
        if (!supportedTokens[token]) revert UnsupportedToken(token);
        if (amount == 0) revert ZeroAmount();
        if (_payments[invoiceId].settled) revert InvoiceAlreadyPaid(invoiceId);

        _payments[invoiceId] = PaymentRecord({
            payer: msg.sender,
            token: token,
            amount: amount,
            paidAt: uint64(block.timestamp),
            settled: true
        });

        IERC20(token).safeTransferFrom(msg.sender, treasury, amount);

        emit PaymentReceived(invoiceId, msg.sender, token, amount, treasury, block.timestamp);
    }

    /// @notice Adds or removes a supported stablecoin (e.g. USDT or USDC).
    function setSupportedToken(address token, bool supported) external onlyOwner {
        if (token == address(0)) revert ZeroAddress();
        supportedTokens[token] = supported;
        emit TokenSupportUpdated(token, supported);
    }

    /// @notice Updates the treasury address where future invoice payments settle.
    function setTreasury(address newTreasury) external onlyOwner {
        if (newTreasury == address(0)) revert ZeroAddress();
        address previous = treasury;
        treasury = newTreasury;
        emit TreasuryUpdated(previous, newTreasury);
    }

    /// @inheritdoc IPaymentGateway
    function isInvoicePaid(bytes32 invoiceId) external view returns (bool) {
        return _payments[invoiceId].settled;
    }

    /// @inheritdoc IPaymentGateway
    function getPayment(bytes32 invoiceId) external view returns (PaymentRecord memory) {
        return _payments[invoiceId];
    }
}
