// Configurações de contato da PlantaBem.
// Troque pelo número oficial no formato internacional, sem espaços ou símbolos.
export const WHATSAPP_NUMBER = '5551992556945'
export const WHATSAPP_DEFAULT_MESSAGE =
  'Olá! Quero conhecer os planos da PlantaBem para cuidar das minhas plantas. 🌱'

export const whatsappLink = (message = WHATSAPP_DEFAULT_MESSAGE) =>
  `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`
