// Entity: Application Startup
// Relationship: Mounts the repository graph and its Inspector at the browser entry point.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import CodeForestApp from './codeforest/CodeForestApp';

const container = document.getElementById('root');
if (container === null) throw new Error('#root is missing in index.html');

createRoot(container).render(
  <StrictMode>
    <CodeForestApp />
  </StrictMode>,
);
