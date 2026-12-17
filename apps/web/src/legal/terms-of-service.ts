import { OPERATOR } from './operator';
import type { LegalDocument } from './types';

// Installation usage template, separate from the source-code license.
export const termsOfService: LegalDocument = {
  title: 'Condiciones de uso — plantilla de instalación',
  version: 'terminos-servicio-2026-12-v1',
  effectiveDate: '16 de diciembre de 2026',
  intro: `Acceso es software para gestionar invitaciones y entradas. Esta instalación es administrada por ${OPERATOR.legalName}. Su responsable debe adaptar estas condiciones antes de habilitar cuentas reales.`,
  sections: [
    {
      heading: 'Tu cuenta y permisos',
      paragraphs: [
        'La administración de tu comunidad otorga los permisos de tu cuenta. No compartas tu contraseña. Cerrá sesión al terminar de usar un dispositivo compartido y comunicá cualquier acceso sospechoso.',
        'Usá los datos de visitantes únicamente para gestionar el acceso autorizado. No evadas permisos ni intentes consultar registros de otras comunidades.',
      ],
    },
    {
      heading: 'Invitaciones y admisión',
      paragraphs: [
        'Invitá solo a personas que esperás y revocá los pases que ya no sean necesarios. Los guardas deben verificar el resultado del servidor y cumplir el procedimiento de identificación de su comunidad.',
        'La decisión de admisión corresponde a la comunidad y su personal. El software no abre portones ni reemplaza la seguridad física. La comunidad necesita un procedimiento alternativo cuando falla la conexión o el servidor.',
      ],
    },
    {
      heading: 'Instalación independiente',
      paragraphs: [
        'El repositorio no ofrece un servicio alojado, una suscripción ni una garantía de disponibilidad. Cada operador mantiene su propia instalación, infraestructura y cuentas.',
        'La licencia del código fuente y estas condiciones de uso tienen propósitos distintos. La administración debe publicar las condiciones aplicables a su instalación y su aviso de privacidad.',
      ],
    },
    {
      heading: 'Contacto',
      paragraphs: [
        `Consultas sobre esta instalación: ${OPERATOR.email}, o la administración de tu comunidad.`,
      ],
    },
  ],
};
