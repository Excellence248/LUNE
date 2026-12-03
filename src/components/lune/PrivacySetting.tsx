import { useEffect, useState } from 'react';
import { Switch } from '@/components/ui/switch';
import { api } from '@/lib/api';
import { showError } from '@/utils/toast';

/** Whether people you chat with see when you're online or were last seen (and, like WhatsApp, you see theirs). */
export const PrivacySetting = () => {
  const [state, setState] = useState<{ available: boolean; hide_last_seen: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    api<{ available: boolean; hide_last_seen: boolean }>('/api/me/privacy').then(setState).catch(() => setState({ available: false, hide_last_seen: false }));
  }, []);
  if (!state) return <p className="text-sm text-white/45">Loading…</p>;
  if (!state.available) return <p className="text-sm text-white/45">Online and last seen aren’t available yet.</p>;

  const toggle = async (show: boolean) => {
    setSaving(true);
    try {
      const saved = await api<{ hide_last_seen: boolean }>('/api/me/privacy', { method: 'POST', body: { hide_last_seen: !show } });
      setState({ available: true, hide_last_seen: saved.hide_last_seen });
    } catch (error) {
      showError(error instanceof Error ? error.message : 'That could not be saved.');
    } finally { setSaving(false); }
  };

  return (
    <label className="flex items-start justify-between gap-4">
      <span>
        <span className="block text-sm font-medium text-white">Show online and last seen</span>
        <span className="mt-0.5 block text-xs leading-relaxed text-white/50">People you chat with see “online” or “last seen today at 14:03”. Turn it off and they won’t, and you won’t see theirs either.</span>
      </span>
      <Switch checked={!state.hide_last_seen} disabled={saving} onCheckedChange={value => void toggle(value)} aria-label="Show online and last seen" />
    </label>
  );
};
