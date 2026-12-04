// Au démarrage du serveur Next (une seule fois, avant toute requête) : la vérification des secrets
// ne concerne que le runtime Node (lecture de /run/secrets), chargée à part pour le runtime Edge.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") await import("./instrumentation-node");
}
