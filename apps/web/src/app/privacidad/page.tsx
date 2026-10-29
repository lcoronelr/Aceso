import type { Metadata } from 'next';
import { LegalDocumentView } from '@/components/LegalDocumentView';
import { privacyNotice } from '@/legal/privacy-notice';

export const metadata: Metadata = { title: privacyNotice.title };

export default function PrivacyNoticePage() {
  return <LegalDocumentView document={privacyNotice} />;
}
