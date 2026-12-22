import { main } from './access/server.mjs';

main().catch((e) => {
  process.stderr.write(`启动失败：${e?.message || e}\n`);
  process.exitCode = 1;
});
