import { build } from 'vite';

// Aislar el build de prueba de los .env del cliente.
process.env.VITE_API_URL = 'http://127.0.0.1:49189';
process.env.VITE_API_BASE_URL = `${process.env.VITE_API_URL}/api`;
process.env.VITE_ENABLE_ANALYTICS = 'false';
await build({ envFile: false, build: { outDir: 'dist/equus-qa' } });
