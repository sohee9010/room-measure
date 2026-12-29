import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // GitHub Pages처럼 하위 주소에 올려도 열리게 한다
  assetsInclude: ['**/*.hdr'],
});
