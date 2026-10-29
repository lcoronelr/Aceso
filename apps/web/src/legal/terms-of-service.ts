import { OPERATOR } from './operator';
import type { LegalDocument } from './types';

// Accepted at account activation. Not yet reviewed by a Nicaraguan lawyer.
export const termsOfService: LegalDocument = {
  title: 'Términos de servicio',
  version: 'terminos-servicio-2026-10-v1',
  effectiveDate: '22 de octubre de 2026',
  intro: `Estos términos regulan el uso de ${OPERATOR.brand} por parte de administradores, residentes y guardas de seguridad de las comunidades que contratan el servicio. Al activar tu cuenta aceptás estos términos y el Aviso de privacidad. Si no estás de acuerdo, no actives tu cuenta y avisale a la administración de tu comunidad.`,
  sections: [
    {
      heading: 'El servicio',
      paragraphs: [
        `${OPERATOR.brand} es una plataforma digital de control de acceso para comunidades residenciales: permite a los residentes invitar visitantes, a los visitantes registrarse y recibir un pase con código QR, y a los guardas verificar ese pase y registrar entradas. ${OPERATOR.brand} es operado por ${OPERATOR.legalName}.`,
        'La comunidad contrata el servicio con el operador mediante un contrato aparte. Tu acceso a la plataforma lo otorga y lo administra tu comunidad.',
      ],
    },
    {
      heading: 'Tu cuenta',
      bullets: [
        'Tu cuenta es personal. No compartas tu contraseña ni permitas que otra persona use tu sesión.',
        'Sos responsable de las acciones realizadas desde tu cuenta. Si sospechás que alguien la usó sin permiso, avisá de inmediato a la administración de tu comunidad.',
        'Los guardas deben cerrar sesión, o bloquear el dispositivo, al terminar su turno si el dispositivo es compartido.',
        'La administración de tu comunidad puede desactivar tu cuenta en cualquier momento, por ejemplo si dejás de residir o de trabajar allí.',
      ],
      paragraphs: [],
    },
    {
      heading: 'Uso permitido',
      paragraphs: ['Al usar la plataforma te comprometés a:'],
      bullets: [
        'Invitar solo a personas que realmente esperás y por el tiempo necesario.',
        'No ingresar datos falsos, ni datos de otras personas sin su conocimiento.',
        'No usar la plataforma para vigilar, acosar o recopilar información de personas fuera del propósito de control de acceso.',
        'No intentar evadir los controles de seguridad, acceder a datos de otras comunidades o interferir con el funcionamiento del servicio.',
        'Tratar los datos de visitantes que veas con confidencialidad y solo para el control de acceso.',
      ],
    },
    {
      heading: 'Responsabilidades de cada rol',
      bullets: [
        'Residentes: son responsables de las invitaciones que emiten y de revocarlas si el visitante ya no es esperado.',
        'Guardas: deben verificar el pase en la plataforma y, cuando la comunidad lo exija, confirmar la identidad del visitante antes de registrar la entrada. La decisión final de ingreso en la garita sigue siendo responsabilidad de la comunidad y su personal de seguridad.',
        'Administradores: definen las políticas de la comunidad (qué datos se piden, duración de invitaciones), gestionan las cuentas y atienden las solicitudes de visitantes sobre sus datos personales.',
      ],
      paragraphs: [],
    },
    {
      heading: 'Disponibilidad del servicio',
      paragraphs: [
        `${OPERATOR.brand} se esfuerza por mantener el servicio disponible de forma continua, pero puede haber interrupciones por mantenimiento, fallas de internet o causas fuera de su control. La plataforma no sustituye la seguridad física de la comunidad: cada comunidad debe tener un procedimiento manual de registro en garita para cuando el servicio o la conexión no estén disponibles.`,
      ],
    },
    {
      heading: 'Datos personales',
      paragraphs: [
        'El tratamiento de datos personales se rige por el Aviso de privacidad, que forma parte de estos términos.',
      ],
    },
    {
      heading: 'Suspensión',
      paragraphs: [
        `${OPERATOR.brand} puede suspender una cuenta que se use en contra de estos términos o que ponga en riesgo la seguridad del servicio o de otras personas, informando a la administración de la comunidad.`,
      ],
    },
    {
      heading: 'Limitación de responsabilidad',
      paragraphs: [
        `En la medida permitida por la ley, ${OPERATOR.brand} no es responsable por daños derivados del ingreso o la negativa de ingreso de una persona, que es decisión de la comunidad y su personal; del uso indebido de una cuenta por su titular o por terceros a quienes este dio acceso; ni de interrupciones del servicio ajenas a su control. Las responsabilidades entre el operador y la comunidad se rigen por su contrato.`,
      ],
    },
    {
      heading: 'Cambios a estos términos',
      paragraphs: [
        'Si estos términos cambian, se publicará la nueva versión en esta página y se avisará a los usuarios. Si el cambio es importante, se pedirá una nueva aceptación.',
      ],
    },
    {
      heading: 'Ley aplicable y contacto',
      paragraphs: [
        `Estos términos se rigen por las leyes de la República de Nicaragua. Consultas: ${OPERATOR.email}, o la administración de tu comunidad.`,
      ],
    },
  ],
};
