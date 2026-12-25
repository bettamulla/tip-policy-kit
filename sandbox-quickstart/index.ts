import { config } from 'dotenv';
config({ path: '.env.local' });

import { Sandbox } from '@vercel/sandbox';

async function main() {
  const sandbox = await Sandbox.getOrCreate({
    name: 'my-sandbox-181161',
    persistent: true,
    networkPolicy: 'deny-all',
  });

  try {
    await sandbox.update({ networkPolicy: 'deny-all' });

    await sandbox.writeFiles([
      {
        path: '/vercel/generated.mjs',
        content: Buffer.from("console.log('Hello from generated code');\n"),
      },
    ]);

    const result = await sandbox.runCommand('node', ['/vercel/generated.mjs']);
    const stdout = await result.stdout();
    const stderr = await result.stderr();
    if (stdout) console.log(stdout);
    if (stderr) console.error(stderr);
    if (result.exitCode !== 0) {
      throw new Error(`generated.mjs exited with code ${result.exitCode}`);
    }
  } finally {
    await sandbox.stop();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
