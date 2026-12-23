import { panelFromHash } from '../lib/panelName.js';
import { CampaignPanel } from './campaign/CampaignPanel.js';
import { HandoutsPanel } from './HandoutsPanel.js';
import { HandoutViewer } from './HandoutViewer.js';
import { HelpWindow } from './HelpWindow.js';
import { HistoryPanel } from './HistoryPanel.js';
import { LootPanel } from './LootPanel.js';
import { MainWindow } from './MainWindow.js';
import { SessionWindow } from './SessionWindow.js';
import { SettingsWindow } from './SettingsWindow.js';
import { SoundboardPanel } from './soundboard/SoundboardPanel.js';
import { LorePanel } from './lore/LorePanel.js';
import { MapPanel } from './map/MapPanel.js';
import { RecallPanel } from './recall/RecallPanel.js';

export function PanelRoot() {
  switch (panelFromHash(window.location.hash)) {
    case 'settings':
      return <SettingsWindow />;
    case 'handouts':
      return (
        <div className="vtt-settings vtt-panel-pad vtt-panel-tight">
          <HandoutsPanel />
        </div>
      );
    case 'handout':
      return <HandoutViewer />;
    case 'session':
      return <SessionWindow />;
    case 'history':
      return (
        <div className="vtt-settings vtt-panel-pad vtt-panel-tight">
          <HistoryPanel />
        </div>
      );
    case 'inventory':
      return (
        <div className="vtt-settings vtt-panel-pad vtt-panel-tight">
          <LootPanel />
        </div>
      );
    case 'campaign':
      return (
        <div className="vtt-settings vtt-panel-pad vtt-panel-tight">
          <CampaignPanel />
        </div>
      );
    case 'help':
      return <HelpWindow />;
    case 'soundboard':
      return (
        <div className="vtt-settings vtt-panel-pad vtt-panel-tight">
          <SoundboardPanel />
        </div>
      );
    case 'recall':
      return (
        <div className="vtt-settings vtt-panel-pad">
          <RecallPanel />
        </div>
      );
    case 'lore':
      return (
        <div className="vtt-settings vtt-panel-pad">
          <LorePanel />
        </div>
      );
    case 'map':
      return (
        <div className="vtt-settings vtt-panel-pad">
          <MapPanel />
        </div>
      );
    default:
      return <MainWindow />;
  }
}
