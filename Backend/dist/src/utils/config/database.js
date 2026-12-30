"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.database = exports.pool = void 0;
const serverless_1 = require("@neondatabase/serverless");
const neon_serverless_1 = require("drizzle-orm/neon-serverless");
const dotenv_1 = require("dotenv");
const ws_1 = __importDefault(require("ws"));
(0, dotenv_1.config)();
// The neon-http driver cannot run transactions ("No transactions support in
// neon-http driver"). Booking creation has to reserve inventory and write the
// booking atomically, so we use the WebSocket pool driver instead. Same
// connection string, same Drizzle API, plus `database.transaction()`.
serverless_1.neonConfig.webSocketConstructor = ws_1.default;
exports.pool = new serverless_1.Pool({
    connectionString: process.env.NEON_DATABASE_URL,
});
exports.database = (0, neon_serverless_1.drizzle)(exports.pool);
