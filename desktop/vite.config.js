import web from '../vite.config.js';

export default {
  build: {
    ...web.build,
    outDir: 'dist-desktop',
    rollupOptions: { input: ['index.html', 'desktop/island.html'] },
  },
};
