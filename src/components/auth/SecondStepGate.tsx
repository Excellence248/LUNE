import type { ReactNode } from 'react';
import AuthShell from '@/components/auth/AuthShell';
import CodeForm from '@/components/auth/CodeForm';
import { useSession } from '@/context/SessionContext';
import { showError } from '@/utils/toast';

/** Stands in front of the app until someone with two-step sign-in has given their code on this device. */
const SecondStepGate = ({ children }: { children: ReactNode }) => {
  const { secondStep, giveSecondStep, signOut } = useSession();
  if (!secondStep) return <>{children}</>;
  return (
    <AuthShell lookAround={false} title="One more step" description="Open your authenticator app and type the code it shows for Lune.">
      <CodeForm onCode={giveSecondStep} onCancel={() => void signOut().catch(() => showError('Log out failed. Please retry.'))} />
    </AuthShell>
  );
};

export default SecondStepGate;
