// Print runtime/creation bytecode sizes for Sotto's contracts (EIP-170 limit: 24,576 bytes runtime).
import { readFileSync } from 'node:fs';

const names = [
  ['contracts/SottoRFQ.sol/SottoRFQ.json', 'SottoRFQ'],
  ['contracts/SottoEscrow.sol/SottoEscrow.json', 'SottoEscrow'],
  ['contracts/mocks/MockConfidentialUSD.sol/MockConfidentialUSD.json', 'MockConfidentialUSD'],
];
for (const [path, name] of names) {
  const a = JSON.parse(readFileSync(`artifacts/${path}`, 'utf8'));
  const runtime = (a.deployedBytecode.length - 2) / 2;
  const creation = (a.bytecode.length - 2) / 2;
  console.log(`${name.padEnd(22)} runtime ${runtime.toLocaleString().padStart(7)} B   creation ${creation.toLocaleString().padStart(7)} B   ${runtime > 24576 ? 'TOO BIG' : 'ok'}`);
}
