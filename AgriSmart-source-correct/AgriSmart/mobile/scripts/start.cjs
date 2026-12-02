const { spawn } = require('node:child_process');

const [variant = 'buyer', ...args] = process.argv.slice(2);
const ports = { buyer: '8081', seller: '8082' };
if (!Object.hasOwn(ports, variant)) throw new Error(`Unknown AgriSmart app variant: ${variant}`);

const server = spawn(process.execPath, [require.resolve('expo/bin/cli'), 'start', '--port', ports[variant], ...args], {
  env: { ...process.env, EXPO_PUBLIC_APP_VARIANT: variant },
  stdio: 'inherit',
});
server.on('error', error => { console.error(error.message); process.exitCode = 1; });
server.on('exit', code => { process.exitCode = code ?? 1; });
