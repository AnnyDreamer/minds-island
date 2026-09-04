export default {
  // host: true → 同时监听局域网，手机直接用终端打印的 Network 地址
  server: { host: true, port: 5180, open: false },
  build: { target: 'es2020', chunkSizeWarningLimit: 1200 },
};
