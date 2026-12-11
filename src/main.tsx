import { render } from 'preact';
import { App } from './App';
import './styles.css';

// Ask the browser to keep our data even when the phone is low on space.
// (Installed apps on Android Chrome are usually granted this automatically.)
navigator.storage?.persist?.().catch(() => {});

render(<App />, document.getElementById('app')!);
