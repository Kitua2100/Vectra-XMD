function dBinary(input = '') {
  if (typeof input !== 'string') throw new TypeError('Binary input must be text');
  const tokens = input.trim() ? input.trim().split(/\\s+/) : [];
  if (tokens.some(token => !/^[01]{1,16}$/.test(token))) {
    throw new Error('Use binary groups containing 1 to 16 digits (0 or 1), separated by spaces.');
  }
  return tokens.map(token => String.fromCharCode(parseInt(token, 2))).join('');
}

function eBinary(input = '') {
  if (typeof input !== 'string') throw new TypeError('Text input must be a string');
  return input.split('').map(char => char.charCodeAt(0).toString(2)).join(' ');
}

module.exports = { dBinary, eBinary };
