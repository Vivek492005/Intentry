import { formatCurrency, toCents } from "./src/money.js";
const cases = [[1234.5, "USD", "$1,234.50"], [1234.5, "INR", "₹1,234.50"], [0, "USD", "$0.00"]];
let ok = typeof formatCurrency === "function" && toCents(1.005) >= 100;
for (const [a, c, want] of cases) if (formatCurrency(a, c) !== want) { console.error(`formatCurrency(${a}, ${c}) != ${want}`); ok = false; }
process.exit(ok ? 0 : 1);
