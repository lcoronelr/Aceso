import type { Metadata } from 'next';
import { LegalDocumentView } from '@/components/LegalDocumentView';
import { termsOfService } from '@/legal/terms-of-service';

export const metadata: Metadata = { title: termsOfService.title };

export default function TermsOfServicePage() {
  return <LegalDocumentView document={termsOfService} />;
}
