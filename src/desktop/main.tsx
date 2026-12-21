import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { ErrorBoundary } from '../components/ErrorBoundary';
import { DesktopApp } from './DesktopApp';
import { preventFileNavigation } from './transcribe-file';
import './desktop.css';

// A file dropped outside the Transcript drop zone must not replace the window.
preventFileNavigation(window);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <DesktopApp />
    </ErrorBoundary>
  </StrictMode>
);
