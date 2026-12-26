type Topic = { name: string; description: string };

/** A first list, for sales and support. Offered by a button, never added without being asked. */
export const STARTING_TOPICS: Record<'fr' | 'en', Topic[]> = {
  fr: [
    { name: 'Prix et devis', description: 'Demande un prix, un devis ou une remise.' },
    { name: 'Découverte du produit', description: 'Veut savoir ce que nous proposons, sans être client.' },
    { name: 'Commande', description: 'Passe, modifie ou annule une commande.' },
    { name: 'Livraison ou délai', description: 'Demande où en est une livraison ou une prestation.' },
    { name: 'Problème technique', description: 'Quelque chose ne fonctionne pas.' },
    { name: 'Aide à l’utilisation', description: 'Demande comment faire, sans panne.' },
    {
      name: 'Facture et paiement',
      description: 'Question sur une facture, un paiement ou un remboursement.',
    },
    { name: 'Rendez-vous', description: 'Prend, déplace ou annule un rendez-vous.' },
    { name: 'Réclamation', description: 'Est mécontent et le dit.' },
    { name: 'Résiliation', description: 'Veut arrêter un contrat ou un abonnement.' },
  ],
  en: [
    { name: 'Price and quote', description: 'Asks for a price, a quote or a discount.' },
    { name: 'Learning about us', description: 'Wants to know what we offer, not a customer yet.' },
    { name: 'Order', description: 'Places, changes or cancels an order.' },
    { name: 'Delivery or delay', description: 'Asks where a delivery or a service stands.' },
    { name: 'Technical problem', description: 'Something does not work.' },
    { name: 'How to use it', description: 'Asks how to do something. Nothing is broken.' },
    { name: 'Invoice and payment', description: 'A question about an invoice, a payment or a refund.' },
    { name: 'Appointment', description: 'Books, moves or cancels an appointment.' },
    { name: 'Complaint', description: 'Is unhappy and says so.' },
    { name: 'Cancellation', description: 'Wants to end a contract or a subscription.' },
  ],
};
