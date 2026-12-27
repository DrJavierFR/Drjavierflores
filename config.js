/* =====================================================================
   CONFIGURACIÓN DEL SITIO — Dr. Javier Flores
   Este es el ÚNICO archivo que necesitas editar.

   SEGURIDAD: este archivo es PÚBLICO (cualquiera puede leerlo en GitHub).
   Aquí NUNCA van contraseñas, usuarios ni claves de IA. Todo eso vive en
   tu servidor de Google (Propiedades del script). Ver GUIA-INSTALACION.md
   ===================================================================== */
window.JF_CONFIG = {
  // Pega aquí la URL de tu servidor de Google (termina en /exec).
  // Sin ella, el sitio público funciona, pero el Acceso Médico queda desactivado.
  API_URL: "https://script.google.com/macros/s/AKfycbwy_F4_crIWwJAl5l-DA7-vM3IOzIfCGew2UflfALD-bBp-SPFfK4xKnOhjxNBu3vC7Bw/exec",

  WHATSAPP: "525640100596",          // 52 + 10 dígitos, sin espacios
  TELEFONO_VISIBLE: "56 4010 0596",

  // Agenda en línea de 4 pasos (termina en WhatsApp). Cambia a false para ocultarla
  // y dejar únicamente el botón de WhatsApp.
  AGENDA_EN_LINEA: true,

  // Horario (si lo cambias, cámbialo también en Code.gs)
  DIAS_LABORALES: [1, 2, 3, 4, 5, 6], // 0=domingo (cerrado), 1=lunes … 6=sábado
  HORA_INICIO: 9,
  HORA_FIN: 16,
  MINUTOS_POR_CITA: 60,
  DIAS_ADELANTE: 90
};
