import React, { useState } from 'react';
import { Header } from '../components/Header';
import { HomeScreen, type ScreenId } from '../components/HomeScreen';
import { AgreementFlow } from '../components/agreement/AgreementFlow';
import { VoiceConversationFlow } from '../components/voice/VoiceConversationFlow';
import { DemoFlow } from '../components/demo/DemoFlow';
import { VerifyScreen } from '../components/VerifyScreen';
import { ErrorBoundary } from '../components/ErrorBoundary';
import {
  loadValidDraft,
  clearDraft,
  type PersistedDraft,
} from '../engines/draft/draft';
import type { ExportPackage } from '../engines/trust/schema';
import '../design-system/tokens.css';
import './App.css';

function isDemoQueryParam(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('demo') === '1';
  } catch {
    return false;
  }
}

export const App: React.FC = () => {
  const initialDemo = isDemoQueryParam();
  const [language, setLanguage] = useState<'hi' | 'en'>('en');
  const [currentScreen, setCurrentScreen] = useState<ScreenId>(
    initialDemo ? 'demo' : 'home',
  );
  const [verifyInitialPkg, setVerifyInitialPkg] = useState<ExportPackage | null>(null);
  const [pendingDraft, setPendingDraft] = useState<PersistedDraft | null>(() =>
    initialDemo ? null : loadValidDraft(),
  );
  const [activeDraft, setActiveDraft] = useState<PersistedDraft | null>(null);

  const handleNavigate = (screen: ScreenId) => {
    setVerifyInitialPkg(null);
    if (screen !== 'create') {
      setActiveDraft(null);
    }
    if (screen === 'home') {
      setPendingDraft(loadValidDraft());
    }
    setCurrentScreen(screen);
  };

  const handleResumeDraft = () => {
    if (!pendingDraft) return;
    setActiveDraft(pendingDraft);
    setLanguage(pendingDraft.language === 'hi-IN' ? 'hi' : 'en');
    setVerifyInitialPkg(null);
    setCurrentScreen('create');
  };

  const handleDiscardDraft = () => {
    clearDraft();
    setPendingDraft(null);
    setActiveDraft(null);
  };

  const handleVerifyFromSealed = (pkg: ExportPackage) => {
    setVerifyInitialPkg(pkg);
    setCurrentScreen('verify');
  };

  return (
    <div className="vachan-app">
      <Header
        language={language}
        onLanguageChange={(lang) => setLanguage(lang)}
      />

      <ErrorBoundary onReset={() => handleNavigate('home')}>
        {currentScreen === 'home' && (
          <HomeScreen
            language={language}
            onNavigate={handleNavigate}
            pendingDraft={pendingDraft}
            onResumeDraft={handleResumeDraft}
            onDiscardDraft={handleDiscardDraft}
          />
        )}

        {currentScreen === 'voice' && (
          <VoiceConversationFlow
            language={language}
            onExitToHome={() => handleNavigate('home')}
            onSwitchToTyped={() => handleNavigate('create')}
            onVerifyPackage={handleVerifyFromSealed}
          />
        )}

        {currentScreen === 'create' && (
          <AgreementFlow
            language={language}
            initialDraft={activeDraft}
            onDraftCleared={() => setPendingDraft(null)}
            onExitToHome={() => handleNavigate('home')}
            onVerifyPackage={handleVerifyFromSealed}
          />
        )}

        {currentScreen === 'verify' && (
          <VerifyScreen
            language={language}
            initialPackage={verifyInitialPkg}
            onBack={() => handleNavigate('home')}
          />
        )}

        {currentScreen === 'demo' && (
          <DemoFlow
            language={language}
            onExitToHome={() => handleNavigate('home')}
            onVerifyPackage={handleVerifyFromSealed}
          />
        )}
      </ErrorBoundary>
    </div>
  );
};

export default App;
