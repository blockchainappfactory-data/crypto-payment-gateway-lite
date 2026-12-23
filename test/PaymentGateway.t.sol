// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {PaymentGateway} from "../contracts/PaymentGateway.sol";
import {IPaymentGateway} from "../contracts/interfaces/IPaymentGateway.sol";
import {MockStablecoin} from "../contracts/mocks/MockStablecoin.sol";

contract PaymentGatewayTest is Test {
    PaymentGateway gateway;
    MockStablecoin usdt;
    MockStablecoin usdc;
    MockStablecoin otherToken;

    address owner = makeAddr("owner");
    address treasury = makeAddr("treasury");
    address customer = makeAddr("customer");

    uint256 constant INITIAL_MINT = 10_000 * 1e6;

    function setUp() public {
        usdt = new MockStablecoin("Tether USD", "USDT", 6, 0, owner);
        usdc = new MockStablecoin("USD Coin", "USDC", 6, 0, owner);
        otherToken = new MockStablecoin("Other Token", "OTH", 18, 0, owner);

        address[] memory tokens = new address[](2);
        tokens[0] = address(usdt);
        tokens[1] = address(usdc);

        gateway = new PaymentGateway(treasury, tokens, owner);

        vm.startPrank(owner);
        usdt.mint(customer, INITIAL_MINT);
        usdc.mint(customer, INITIAL_MINT);
        vm.stopPrank();
    }

    function test_InitialState() public view {
        assertEq(gateway.owner(), owner);
        assertEq(gateway.treasury(), treasury);
        assertTrue(gateway.supportedTokens(address(usdt)));
        assertTrue(gateway.supportedTokens(address(usdc)));
        assertFalse(gateway.supportedTokens(address(otherToken)));
    }

    function test_PayInvoiceWithUSDC() public {
        bytes32 invoiceId = keccak256("order-1001");
        uint256 amount = 49_990_000; // 49.99 USDC (6 decimals)

        vm.startPrank(customer);
        usdc.approve(address(gateway), amount);

        vm.expectEmit(true, true, true, true);
        emit IPaymentGateway.PaymentReceived(
            invoiceId,
            customer,
            address(usdc),
            amount,
            treasury,
            block.timestamp
        );
        gateway.payInvoice(invoiceId, address(usdc), amount);
        vm.stopPrank();

        assertTrue(gateway.isInvoicePaid(invoiceId));
        assertEq(usdc.balanceOf(treasury), amount);
        assertEq(usdc.balanceOf(customer), INITIAL_MINT - amount);

        IPaymentGateway.PaymentRecord memory record = gateway.getPayment(invoiceId);
        assertEq(record.payer, customer);
        assertEq(record.token, address(usdc));
        assertEq(record.amount, amount);
        assertTrue(record.settled);
    }

    function test_PayInvoiceWithUSDT() public {
        bytes32 invoiceId = keccak256("order-1002");
        uint256 amount = 120 * 1e6; // 120.00 USDT

        vm.startPrank(customer);
        usdt.approve(address(gateway), amount);
        gateway.payInvoice(invoiceId, address(usdt), amount);
        vm.stopPrank();

        assertTrue(gateway.isInvoicePaid(invoiceId));
        assertEq(usdt.balanceOf(treasury), amount);
    }

    function test_RevertWhen_UnsupportedToken() public {
        bytes32 invoiceId = keccak256("order-bad-token");
        vm.expectRevert(abi.encodeWithSelector(PaymentGateway.UnsupportedToken.selector, address(otherToken)));
        vm.prank(customer);
        gateway.payInvoice(invoiceId, address(otherToken), 100);
    }

    function test_RevertWhen_InvoiceAlreadyPaid() public {
        bytes32 invoiceId = keccak256("order-duplicate");
        uint256 amount = 25 * 1e6;

        vm.startPrank(customer);
        usdc.approve(address(gateway), amount * 2);
        gateway.payInvoice(invoiceId, address(usdc), amount);

        vm.expectRevert(abi.encodeWithSelector(PaymentGateway.InvoiceAlreadyPaid.selector, invoiceId));
        gateway.payInvoice(invoiceId, address(usdc), amount);
        vm.stopPrank();
    }

    function test_RevertWhen_ZeroAmountOrEmptyInvoice() public {
        vm.expectRevert(PaymentGateway.EmptyInvoiceId.selector);
        vm.prank(customer);
        gateway.payInvoice(bytes32(0), address(usdc), 10 * 1e6);

        vm.expectRevert(PaymentGateway.ZeroAmount.selector);
        vm.prank(customer);
        gateway.payInvoice(keccak256("order-zero"), address(usdc), 0);
    }

    function test_OwnerCanUpdateConfig_NonOwnerReverts() public {
        address newTreasury = makeAddr("newTreasury");

        vm.prank(owner);
        gateway.setTreasury(newTreasury);
        assertEq(gateway.treasury(), newTreasury);

        vm.prank(owner);
        gateway.setSupportedToken(address(usdt), false);
        assertFalse(gateway.supportedTokens(address(usdt)));

        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, customer));
        vm.prank(customer);
        gateway.setTreasury(customer);
    }
}
