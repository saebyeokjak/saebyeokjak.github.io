import { render } from 'preact';
import { App } from './ui/App.tsx';
import './ui/style.css';
import { setupUpdates } from './update.ts';

render(<App />, document.getElementById('app')!);

if (import.meta.env.PROD) setupUpdates();
