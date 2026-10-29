import { OPERATOR } from './operator';
import type { LegalDocument } from './types';

// Structured around Ley 787 Art. 7 (what must be disclosed before collecting
// data) and Decreto 36-2012 Arts. 4-16. Not yet reviewed by a Nicaraguan lawyer.
export const privacyNotice: LegalDocument = {
  title: 'Aviso de privacidad',
  version: 'aviso-privacidad-2026-10-v1',
  effectiveDate: '22 de octubre de 2026',
  intro: `Este aviso explica qué datos personales se recopilan a través de ${OPERATOR.brand}, para qué se usan, quién los ve, cuánto tiempo se guardan y cómo podés ejercer tus derechos, conforme a la Ley No. 787, Ley de Protección de Datos Personales, y su Reglamento (Decreto 36-2012). Aplica a visitantes, residentes, guardas y administradores de las comunidades que usan ${OPERATOR.brand}.`,
  sections: [
    {
      heading: 'Quién es responsable de tus datos',
      paragraphs: [
        'El responsable de tus datos es la comunidad (residencial, condominio o urbanización) que te invitó o en la que tenés una cuenta. Su nombre aparece en la pantalla de registro y en tu pase. La comunidad decide qué datos pide y para qué los usa dentro de esta plataforma.',
        `${OPERATOR.brand} es la plataforma tecnológica que la comunidad contrata para gestionar su control de acceso. ${OPERATOR.brand} trata los datos por encargo de la comunidad, únicamente para prestarle ese servicio, y nunca para fines propios. Operador: ${OPERATOR.legalName}, con domicilio en ${OPERATOR.address}. Contacto: ${OPERATOR.email}.`,
      ],
    },
    {
      heading: 'Qué datos se recopilan',
      paragraphs: ['De los visitantes, según lo que exija cada comunidad:'],
      bullets: [
        'Nombre completo (siempre).',
        'Tipo y número de documento de identidad. El número completo nunca se guarda: solo se conservan los últimos 4 dígitos y un código cifrado de un solo sentido que permite reconocer visitas repetidas, pero no reconstruir el número.',
        'Fecha de nacimiento y teléfono, solo si la comunidad los exige.',
        'Placa del vehículo, si la indicás (opcional).',
        'Fecha, hora y garita de cada entrada y salida, y el guarda que la registró.',
        'Dirección IP y tipo de navegador al momento de aceptar este aviso, como prueba de tu consentimiento.',
        'De residentes, guardas y administradores: nombre, correo electrónico, unidad o garita asignada, contraseña (guardada solo como código cifrado) y el registro de las acciones realizadas en la plataforma.',
      ],
    },
    {
      heading: 'Para qué se usan',
      paragraphs: [
        'Los datos se usan exclusivamente para: verificar que una persona fue invitada por un residente; permitir o negar su ingreso en la garita; llevar el registro de entradas y salidas de la comunidad; atender incidentes de seguridad; y enviar a los usuarios avisos sobre sus invitaciones y visitas.',
        'Los datos no se usan para publicidad, no se venden y no se usan para ningún fin distinto a los indicados (Ley 787, Art. 7 g).',
      ],
    },
    {
      heading: 'Quién puede ver tus datos',
      paragraphs: [
        'Dentro de la comunidad: la administración y los guardas de seguridad ven los datos necesarios para controlar el acceso. El residente que te invitó ve tu nombre y el estado de tu pase y de tus visitas.',
        `${OPERATOR.brand} solo accede a los datos cuando es necesario para dar soporte técnico o mantener la seguridad del servicio, bajo obligación de confidencialidad (Ley 787, Art. 12).`,
        'Los datos solo se entregan a terceros con tu consentimiento, por orden judicial o cuando una ley lo exija (Ley 787, Arts. 8 y 13).',
      ],
    },
    {
      heading: 'Datos obligatorios y consecuencias',
      paragraphs: [
        'Los datos marcados como obligatorios en el formulario de registro son necesarios para emitir tu pase de acceso. Si no los proporcionás, no se podrá emitir el pase y deberás ingresar mediante el procedimiento manual que la comunidad tenga en su garita. Proporcionar datos falsos o inexactos puede causar que se te niegue el ingreso.',
      ],
    },
    {
      heading: 'Dónde se guardan y cómo se protegen',
      paragraphs: [
        'Los datos se alojan en servidores de un proveedor de servicios en la nube que pueden estar ubicados fuera de Nicaragua. Toda comunicación con la plataforma viaja cifrada (HTTPS).',
        'Medidas de seguridad: el número de documento y las contraseñas se guardan solo como códigos cifrados de un solo sentido; cada comunidad solo puede ver sus propios datos; el acceso a la plataforma requiere usuario y contraseña por rol; y las acciones administrativas quedan registradas en una bitácora de auditoría (Ley 787, Art. 11).',
      ],
    },
    {
      heading: 'Cuánto tiempo se guardan',
      paragraphs: [
        'Los datos de visitantes y el registro de sus entradas se conservan mientras el pase esté vigente y hasta 90 días después de su vencimiento, salvo que la comunidad haya acordado un plazo distinto en su contrato o que los datos se necesiten para atender un incidente de seguridad o un requerimiento de autoridad competente. Vencido ese plazo, se eliminan.',
        'Los datos de cuentas de residentes, guardas y administradores se conservan mientras la cuenta esté activa y se eliminan cuando la comunidad la da de baja o termina su contrato, salvo los registros de auditoría que deban conservarse por obligación legal o contractual.',
      ],
    },
    {
      heading: 'Tus derechos y cómo ejercerlos',
      paragraphs: [
        'Tenés derecho a pedir acceso a tus datos, y a que se rectifiquen, actualicen, completen o cancelen; a oponerte a su tratamiento; y a revocar tu consentimiento en cualquier momento, sin efecto retroactivo (Ley 787, Arts. 6, 17 y 19). Ejercer estos derechos es gratuito.',
        `Para ejercerlos, escribí a la administración de la comunidad usando el contacto que aparece en tu pantalla de registro, o a ${OPERATOR.email}. Indicá tu nombre, la comunidad y lo que solicitás; se te podrá pedir que acredites tu identidad. Las solicitudes de acceso se responden dentro de 10 días hábiles y las de rectificación o cancelación dentro de 5 días hábiles.`,
        'Si revocás tu consentimiento, tu pase dejará de funcionar y deberás ingresar mediante el procedimiento manual de la comunidad.',
        'Si tu solicitud no es atendida, podés acudir a la Dirección de Protección de Datos Personales del Ministerio de Hacienda y Crédito Público (Ley 787, Arts. 47 y 48).',
      ],
    },
    {
      heading: 'Tecnologías usadas en la plataforma',
      paragraphs: [
        'La plataforma usa una cookie técnica de sesión para mantener abierta la sesión de residentes, guardas y administradores. No usa cookies de publicidad ni de rastreo. Podés borrar las cookies desde tu navegador; si lo hacés, deberás iniciar sesión de nuevo.',
      ],
    },
    {
      heading: 'Cambios a este aviso',
      paragraphs: [
        'Si este aviso cambia, se publicará la nueva versión en esta página con una nueva fecha y número de versión, y se pedirá una nueva aceptación cuando el cambio afecte el uso de tus datos (Ley 787, Art. 12). Cada aceptación queda registrada con la versión exacta que se mostró.',
      ],
    },
  ],
};
