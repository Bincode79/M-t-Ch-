import { createRoot } from 'react-dom/client';
import App from './App';
import { TicketRenderPage } from './TicketRenderPage';
import './index.css';

// "?render=<token>" is opened only by the server's headless browser to draw one ticket for the bot.
const renderToken = new URLSearchParams(window.location.search).get('render');

createRoot(document.getElementById('root')!).render(
  renderToken ? <TicketRenderPage token={renderToken} /> : <App />,
);
