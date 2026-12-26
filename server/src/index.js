import { config } from './config.js';
import { createApp } from './app.js';

const { server, close } = createApp();

server.listen(config.port, () => {
  console.log(`Krikbuzz Live server listening on http://localhost:${config.port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await close();
    process.exit(0);
  });
}
