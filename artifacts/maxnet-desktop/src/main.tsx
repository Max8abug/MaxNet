import { createRoot } from 'react-dom/client';
import { setBaseUrl } from '@workspace/api-client-react';

import App from './App';
import { ErrorBoundary } from '@/components/error-boundary';
import { applyTheme, getPrefs } from '@/lib/maxnet';

import './index.css';

// Keep companion calls under its mount, never the website's /api namespace.
setBaseUrl(import.meta.env.BASE_URL.replace(/\/$/, ''));
applyTheme(getPrefs().screen);

createRoot(document.getElementById('root')!, {
  // Keeps caught errors off reportError(), which would raise the dev overlay.
  onCaughtError: (error, errorInfo) => {
    console.error(error, errorInfo.componentStack);
  },
}).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
