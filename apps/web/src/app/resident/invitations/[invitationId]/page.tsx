'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import type { InvitationDto } from '@acceso/types';
import { getInvitation } from '@/lib/resources';
import { InvitationDetailCard } from '@/components/InvitationDetailCard';
import { LoadingState, ErrorState } from '@/components/PageStates';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.resident;

export default function InvitationDetailPage() {
  const params = useParams<{ invitationId: string }>();
  const [invitation, setInvitation] = useState<InvitationDto | null>(null);
  const [error, setError] = useState(false);

  async function load() {
    setError(false);
    try {
      setInvitation(await getInvitation(params.invitationId));
    } catch {
      setError(true);
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount/param-change; setState happens async after the await inside load(), not synchronously here.
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.invitationId]);

  if (error) {
    return (
      <ErrorState
        title={t.common.errorTitle}
        retryLabel={t.common.errorRetry}
        onRetry={() => void load()}
      />
    );
  }
  if (!invitation) {
    return <LoadingState label={t.common.loading} />;
  }

  return (
    <div>
      <Link
        href="/resident/invitations"
        className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700 hover:underline"
      >
        <ArrowLeft size={16} /> {t.invitations.backToList}
      </Link>
      <h1 className="mb-4 mt-2 text-2xl font-bold text-slate-900">{t.detail.title}</h1>
      <InvitationDetailCard
        invitation={invitation}
        timeZone={invitation.organizationTimezone}
        onRevoked={(updated) => setInvitation(updated)}
      />
    </div>
  );
}
