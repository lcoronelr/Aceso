import { OPERATOR } from './operator';
import type { LegalDocument } from './types';

// Deployment template: the operator must adapt this before collecting real data.
export const privacyNotice: LegalDocument = {
  title: 'Aviso de privacidad — plantilla de instalación',
  version: 'aviso-privacidad-2026-12-v1',
  effectiveDate: '16 de diciembre de 2026',
  intro:
    'Esta es una plantilla para una instalación independiente de Acceso. El responsable debe completar sus datos, proveedores, plazos de conservación y procedimientos antes de recopilar datos reales.',
  sections: [
    {
      heading: 'Responsable de esta instalación',
      paragraphs: [
        `Responsable: ${OPERATOR.legalName}. Domicilio: ${OPERATOR.address}. Contacto: ${OPERATOR.email}.`,
        'La comunidad administra esta instalación y decide sus políticas de acceso. Los autores del código abierto no operan esta instalación ni reciben sus registros por el hecho de publicar el código.',
      ],
    },
    {
      heading: 'Datos usados para gestionar el acceso',
      paragraphs: [
        'Se registran nombres, invitaciones, pases y entradas. Según la política de la comunidad, pueden solicitarse documento de identidad, fecha de nacimiento, teléfono y placa del vehículo. Del documento se conservan un hash de búsqueda y los últimos cuatro caracteres, no el número completo.',
        'Las cuentas incluyen nombre, correo, contraseña protegida mediante hash y asignaciones a unidades o garitas. Los registros de consentimiento y auditoría pueden incluir dirección IP y navegador.',
      ],
    },
    {
      heading: 'Acceso a los datos y proveedores',
      paragraphs: [
        'Los permisos limitan lo que residentes, guardas y administradores pueden consultar. El administrador de la instalación tiene acceso privilegiado y sus consultas sensibles quedan auditadas.',
        'El operador debe indicar dónde aloja los datos y qué proveedores utiliza. Si habilita correo o WhatsApp, esos proveedores procesan los datos necesarios para entregar los mensajes. WhatsApp es opcional y requiere consentimiento.',
      ],
    },
    {
      heading: 'Conservación y solicitudes',
      paragraphs: [
        'El operador debe definir y publicar los plazos de conservación y el procedimiento para consultar, corregir o eliminar datos. El software no elimina automáticamente los registros al vencer un pase ni garantiza un plazo de borrado.',
        `Para solicitudes sobre tus datos o alternativas al registro digital, contactá a la administración de tu comunidad o a ${OPERATOR.email}.`,
      ],
    },
    {
      heading: 'Sesión y versiones',
      paragraphs: [
        'La aplicación utiliza una cookie de sesión para las cuentas autenticadas. El operador debe revisar esta plantilla cuando cambie su instalación y actualizar la versión del aviso; la aceptación registra la versión mostrada.',
      ],
    },
  ],
};
