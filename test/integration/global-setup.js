// Fixa o fuso em UTC. Na análise vimos que 6 testes originais falham no fuso
// America/Sao_Paulo, então os testes novos não dependem do fuso da máquina.
module.exports = async () => {
  process.env.TZ = 'UTC';
  process.env.DATABASE_NAME =
    process.env.DATABASE_NAME_INTEGRATION || 'permacoop_integration';
};
