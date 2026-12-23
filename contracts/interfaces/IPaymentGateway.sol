// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title IPaymentGateway
/// @notice Interface for a non-custodial, self-hosted USDT/USDC payment gateway.
/// @dev Payments settle directly to the merchant `treasury` and emit
///      `PaymentReceived` events consumed by the off-chain webhook listener.
interface IPaymentGateway {
    struct PaymentRecord {
        address payer;
        address token;
        uint256 amount;
        uint64 paidAt;
        bool settled;
    }

    /// @notice Emitted when an invoice is settled in an allowlisted stablecoin.
    event PaymentReceived(
        bytes32 indexed invoiceId,
        address indexed payer,
        address indexed token,
        uint256 amount,
        address treasury,
        uint256 timestamp
    );

    /// @notice Emitted when a stablecoin is added to or removed from the allowlist.
    event TokenSupportUpdated(address indexed token, bool supported);

    /// @notice Emitted when the merchant treasury address is updated.
    event TreasuryUpdated(address indexed previousTreasury, address indexed newTreasury);

    /// @notice Pays an invoice in a supported ERC-20 stablecoin (e.g. USDT or USDC).
    function payInvoice(bytes32 invoiceId, address token, uint256 amount) external;

    /// @notice Returns true if `invoiceId` has already been settled.
    function isInvoicePaid(bytes32 invoiceId) external view returns (bool);

    /// @notice Returns the recorded settlement details for `invoiceId`.
    function getPayment(bytes32 invoiceId) external view returns (PaymentRecord memory);

    /// @notice Returns true if `token` is allowlisted for invoice settlement.
    function supportedTokens(address token) external view returns (bool);

    /// @notice Returns the merchant treasury address receiving all settled payments.
    function treasury() external view returns (address);
}
