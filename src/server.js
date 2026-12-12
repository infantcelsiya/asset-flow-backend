const http = require('http');
const app = require('./app');
const env = require('./config/env');
const connectDB = require('./config/db');
const { initSocket } = require('./sockets');

const startServer = async () => {
  await connectDB();

  const server = http.createServer(app);
  initSocket(server);

  server.listen(env.port, '0.0.0.0', () => {
    console.log(`AssetFlow server running in ${env.nodeEnv} mode on http://0.0.0.0:${env.port}`);
  });
};

startServer();
