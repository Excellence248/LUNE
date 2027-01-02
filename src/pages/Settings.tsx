import { Settings as SettingsIcon } from 'lucide-react';
import Layout from '@/components/lune/Layout';
import AppearancePanel from '@/components/lune/AppearancePanel';
import { ModerationSection } from '@/components/lune/ModerationNotices';
import { AccountSection, BlockedSection, MutedWordsSection, DataSection, SettingsCard } from '@/components/lune/AccountSettings';
import { LanguageSection } from '@/components/lune/Translate';
import { SecuritySection } from '@/components/lune/SecuritySection';
import { PageHeader } from '@/components/lune/Brand';
import { PushSetting } from '@/components/lune/PushControl';
import { PrivacySetting } from '@/components/lune/PrivacySetting';

const Settings = () => (
  <Layout>
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="Settings" icon={SettingsIcon} title="Make Lune yours" description="Notifications, privacy, your account and its security, who you’ve blocked, how Lune looks, and your data." />
      <SettingsCard title="Notifications"><PushSetting /></SettingsCard>
      <SettingsCard title="Privacy"><PrivacySetting /></SettingsCard>
      <AccountSection />
      <SecuritySection />
      <LanguageSection />
      <BlockedSection />
      <MutedWordsSection />
      <ModerationSection />
      <SettingsCard title="Appearance" description="Pick a background for the app and a wallpaper for your chats, or use your own picture."><AppearancePanel /></SettingsCard>
      <div className="hidden [@media(pointer:fine)]:block"><SettingsCard title="Keyboard shortcuts" description="Press ? anywhere in Lune to see them all: J and K to move through posts, N to write, / to search.">{null}</SettingsCard></div>
      <DataSection />
    </div>
  </Layout>
);

export default Settings;
