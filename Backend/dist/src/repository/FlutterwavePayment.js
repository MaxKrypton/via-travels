"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.paymentRepository = exports.generateTxRef = void 0;
const helpers_1 = require("../utils/helpers");
const axios_1 = __importDefault(require("axios"));
const crypto_1 = __importDefault(require("crypto"));
// Flutterwave will be initialized lazily when needed
console.log('🔧 Flutterwave Configuration:');
console.log(`   API URL: ${helpers_1.SECRETS.FLUTTERWAVE_API_URL}`);
const generateTxRef = () => {
    return `rwpay_${Date.now()}_${crypto_1.default.randomBytes(6).toString('hex')}`;
};
exports.generateTxRef = generateTxRef;
class FlutterWavePaymentRepository {
    Payment(userDetails, subAccountId, split) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            try {
                const { amount, currency = 'RWF', email, phone_number, name, customizationsTitle, customizationsDescription, redirect_url, } = userDetails;
                // Validation
                if (!amount) {
                    return {
                        status: helpers_1.HttpStatusCodes.BAD_REQUEST,
                        message: 'Missing required field: amount',
                    };
                }
                if (!email || !name) {
                    return {
                        status: helpers_1.HttpStatusCodes.BAD_REQUEST,
                        message: 'Missing required fields: email and name',
                    };
                }
                // Reuse the booking's reference when given one, so the webhook can always
                // resolve a payment back to the booking that created it.
                const tx_ref = userDetails.tx_ref || (0, exports.generateTxRef)();
                // Build payload - only include subaccounts if subAccountId is provided
                const payload = {
                    tx_ref,
                    amount: parseFloat(String(amount)),
                    currency,
                    redirect_url: redirect_url || helpers_1.SECRETS.PAYMENT_REDIRECT_URL,
                    customer: {
                        email,
                        phonenumber: phone_number || '250000000000',
                        name,
                    },
                    customizations: {
                        title: customizationsTitle || 'Via Travels Booking',
                        description: customizationsDescription || 'Hotel room booking payment',
                        logo: helpers_1.SECRETS.BRAND_LOGO_URL,
                    },
                    configurations: {
                        session_duration: 30,
                        max_retry_attempt: 2,
                    },
                };
                // Split the settlement so the hotel is paid directly and Via retains only
                // its commission. The rate used to be hardcoded at 5%; it now comes from
                // the pricing engine, which reads each hotel's negotiated rate.
                const effectiveSubAccount = (split === null || split === void 0 ? void 0 : split.subAccountId) || subAccountId;
                if (effectiveSubAccount) {
                    payload.subaccounts = [
                        (split === null || split === void 0 ? void 0 : split.commissionAmount) !== undefined
                            ? {
                                id: effectiveSubAccount,
                                transaction_charge_type: 'flat',
                                transaction_charge: split.commissionAmount,
                            }
                            : {
                                id: effectiveSubAccount,
                                transaction_charge_type: 'percentage',
                                transaction_charge: 0.05,
                            },
                    ];
                }
                console.log('💳 ============ PAYMENT INITIATION START ============');
                console.log(`   Transaction Ref: ${tx_ref}`);
                console.log(`   Amount: ${amount} ${currency}`);
                console.log(`   Customer: ${name} (${email})`);
                try {
                    const response = yield axios_1.default.post(`${helpers_1.SECRETS.FLUTTERWAVE_API_URL}`, payload, {
                        headers: {
                            Authorization: `Bearer ${helpers_1.SECRETS.FLW_SECRET_KEY}`,
                            'Content-Type': 'application/json',
                        },
                    });
                    console.log('✅ Payment initiated successfully!');
                    console.log(`   Status: ${response.data.status}`);
                    const { status, data } = response.data;
                    const { link } = data;
                    if (status === 'success') {
                        console.log(`   Checkout Link: ${link}`);
                        console.log('============ PAYMENT INITIATION END ============\n');
                        return {
                            status: helpers_1.HttpStatusCodes.OK,
                            message: `Complete your payment within 30 minutes using the checkout link to secure your booking`,
                            data: {
                                checkout_link: link,
                                tx_ref,
                            },
                        };
                    }
                    else {
                        console.error('❌ Payment initiation returned non-success status');
                        console.error('============ PAYMENT INITIATION END ============\n');
                        return {
                            status: helpers_1.HttpStatusCodes.BAD_REQUEST,
                            message: 'Payment processing failed',
                            data: response.data
                        };
                    }
                }
                catch (error) {
                    console.error('❌ ============ PAYMENT ERROR ============');
                    console.error(`   Status: ${(_a = error.response) === null || _a === void 0 ? void 0 : _a.status}`);
                    console.error(`   Message: ${error.message}`);
                    if ((_b = error.response) === null || _b === void 0 ? void 0 : _b.data) {
                        console.error(`   Flutterwave Error:`, JSON.stringify(error.response.data, null, 2));
                    }
                    console.error('============ PAYMENT ERROR END ============\n');
                    return {
                        status: helpers_1.HttpStatusCodes.BAD_REQUEST,
                        message: `Payment processing failed: ${((_d = (_c = error.response) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.message) || error.message}`,
                        data: (_e = error.response) === null || _e === void 0 ? void 0 : _e.data
                    };
                }
            }
            catch (error) {
                console.error('❌ Unexpected error in payment processing:', error);
                return {
                    status: helpers_1.HttpStatusCodes.INTERNAL_SERVER_ERROR,
                    message: `Card payment processing failed: ${(error === null || error === void 0 ? void 0 : error.message) || error}`,
                };
            }
        });
    }
    // Method to verify payment status
    verifyPayment(tx_ref) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            if (!tx_ref) {
                return {
                    status: helpers_1.HttpStatusCodes.BAD_REQUEST,
                    message: 'Transaction reference is required',
                };
            }
            console.log('🔍 ============ PAYMENT VERIFICATION START ============');
            console.log(`   Transaction Ref: ${tx_ref}`);
            try {
                const response = yield axios_1.default.get(
                // The plain /transactions address returns a list, whose status can never read 'successful'.
                `${helpers_1.SECRETS.FLUTTERWAVE_PAYMENT_VERIFICATION_URL.replace(/\/+$/, '')}/verify_by_reference?tx_ref=${encodeURIComponent(tx_ref)}`, {
                    headers: {
                        Authorization: `Bearer ${helpers_1.SECRETS.FLW_SECRET_KEY}`,
                        'Content-Type': 'application/json',
                    },
                });
                const { status, data } = response.data;
                console.log(`   Verification Status: ${status}`);
                if (status === 'success' && (data === null || data === void 0 ? void 0 : data.status) === 'successful' && (data === null || data === void 0 ? void 0 : data.tx_ref) === tx_ref) {
                    console.log('✅ Payment verified successfully!');
                    console.log(`   Amount: ${data.amount} ${data.currency}`);
                    console.log(`   Payment Status: ${data.status}`);
                    console.log('============ PAYMENT VERIFICATION END ============\n');
                    return {
                        status: helpers_1.HttpStatusCodes.OK,
                        message: 'Payment was done successfully',
                        data: data
                    };
                }
                else {
                    console.error('❌ Payment verification failed or payment is not successful');
                    console.error(`   Payment Status: ${(data === null || data === void 0 ? void 0 : data.status) || 'unknown'}`);
                    console.error('============ PAYMENT VERIFICATION END ============\n');
                    return {
                        status: helpers_1.HttpStatusCodes.BAD_REQUEST,
                        message: (data === null || data === void 0 ? void 0 : data.status)
                            ? `Payment is ${data.status}`
                            : 'Payment verification failed',
                        data: response.data
                    };
                }
            }
            catch (error) {
                console.error('❌ ============ VERIFICATION ERROR ============');
                console.error(`   Status: ${(_a = error.response) === null || _a === void 0 ? void 0 : _a.status}`);
                console.error(`   Message: ${error.message}`);
                if ((_b = error.response) === null || _b === void 0 ? void 0 : _b.data) {
                    console.error(`   Error Details:`, JSON.stringify(error.response.data, null, 2));
                }
                console.error('============ VERIFICATION ERROR END ============\n');
                return {
                    status: helpers_1.HttpStatusCodes.BAD_REQUEST,
                    message: `Encountered an error while verifying payment: ${(error === null || error === void 0 ? void 0 : error.message) || error}`,
                    data: (_c = error.response) === null || _c === void 0 ? void 0 : _c.data
                };
            }
        });
    }
}
exports.paymentRepository = new FlutterWavePaymentRepository();
