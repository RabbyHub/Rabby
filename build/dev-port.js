// dev:hot 开发服务器的端口。默认从 3173 开始，被占用就依次往后找，所以多个
// worktree 可以同时跑 dev:hot。用 DEV_PORT 指定时只用那一个端口：
// DEV_PORT=3180 yarn dev:hot
const { once } = require('events');
const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');

const paths = require('./paths');

const DEFAULT_PORT = 3173;
const MAX_ATTEMPTS = 20;

// 使用者能自己处理的错误，只打印 message，不打印调用栈
class DevServerError extends Error {}

const parsePort = (value) => {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new DevServerError(
      `DEV_PORT 需要是 1-65535 之间的端口号，当前是 "${value}"`
    );
  }
  return port;
};

// 直接监听，不先探测再监听：两个 dev:hot 同时启动时，探测到的空闲端口可能
// 在监听之前就被另一个占用
const listenOnDevPort = async (
  handler,
  { devPort = process.env.DEV_PORT, firstPort = DEFAULT_PORT } = {}
) => {
  const first = devPort ? parsePort(devPort) : firstPort;
  const last = devPort ? first : first + MAX_ATTEMPTS - 1;
  for (let port = first; port <= last; port++) {
    const server = http.createServer(handler);
    try {
      server.listen(port, 'localhost');
      await once(server, 'listening');
      return server;
    } catch (err) {
      if (err.code !== 'EADDRINUSE') throw err;
    }
  }
  throw new DevServerError(
    devPort
      ? `端口 ${first} 已被占用。去掉 DEV_PORT 会自动选一个空闲端口。`
      : `端口 ${first}-${last} 都已被占用，请用 DEV_PORT 指定其他端口。`
  );
};

// 同一个输出目录只能有一个 dev:hot：两个会互相清空、覆盖对方的产物。换端口后
// 端口冲突不再能拦住第二个，所以启动时记下进程和端口，下次启动前检查。
const recordFile = (outputPath) =>
  paths.rootResolve(
    `node_modules/.cache/dev-hot/${path.basename(outputPath)}.json`
  );

const saveRunning = (outputPath, port, file = recordFile(outputPath)) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    JSON.stringify({ pid: process.pid, port, outputPath })
  );
};

const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
};

const isListening = async (port) => {
  const socket = net.connect(port, 'localhost');
  try {
    await once(socket, 'connect');
    return true;
  } catch {
    return false;
  } finally {
    socket.destroy();
  }
};

const assertNotRunning = async (outputPath, file = recordFile(outputPath)) => {
  let running;
  try {
    running = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return;
  }
  // 复制 node_modules 会把别的 worktree 的记录也带过来，所以要比对输出目录；
  // 进程崩溃后 pid 可能被别的程序复用，所以还要看端口是否在监听
  if (
    running.outputPath === outputPath &&
    isAlive(running.pid) &&
    (await isListening(running.port))
  ) {
    throw new DevServerError(
      `这个目录已有一个 dev:hot 在运行（端口 ${running.port}，pid ${running.pid}），` +
        `两个会互相覆盖 ${path.basename(outputPath)} 里的产物。请先停掉它。`
    );
  }
};

module.exports = {
  DEFAULT_PORT,
  DevServerError,
  assertNotRunning,
  listenOnDevPort,
  saveRunning,
};
