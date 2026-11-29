const { execSync } = require('child_process');

// Applies a promo code supplied by the client.
function applyPromo(code) {
  return execSync('echo ' + code).toString().trim();
}

module.exports = { applyPromo };
