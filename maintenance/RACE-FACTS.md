# Percursos e tarifas individuais

A recolha mínima existente e os novos dados têm regras independentes. O GitHub verifica catorze edições de 2027 em páginas individuais. A lista de feeds com licença ou autorização escrita continua vazia. O formulário /organizador também aceita distâncias, D+ e fases de inscrição declarados pelo próprio organizador. Exige autorização expressa e revisão administrativa antes de gravar os valores na prova.

## Publicação

- O workflow `scraper.yml` usa o ambiente `scraper-production` em master. A etapa semanal e a execução manual `facts` validam os testes antes de consultar as referências. A execução manual não executa os outros scrapers.
- Só o processo Node no GitHub lê as páginas externas. Escreve diretamente na base de dados e reconstrói o catálogo quando existe uma alteração. A Vercel serve a lista e o detalhe pelos caminhos existentes. A comparação e os filtros de percursos correm no navegador.
- Cada referência corresponde a uma edição, URL HTTPS pública sem parâmetros e campos delimitados. O processo não segue redirecionamentos nem lê GPX, cartazes, listas de atletas ou documentos. Não solicita dados de utilizadores. Após uma falha, não tenta outros endereços do mesmo domínio nessa execução.
- Uma edição com data apenas aproximada fica excluída. O processo não substitui uma declaração do organizador. Dados automáticos sem confirmação recente deixam de entrar na interface após nove dias. Não confundir o dia em que a página foi consultada com uma confirmação de vagas.
- À quarta-feira, no ciclo das 01h10 UTC, a etapa de verificação corre mesmo se outra fonte falhar. Se os testes falharem ou a execução for cancelada, a etapa fica bloqueada. O resumo por edição indica pedidos, campos confirmados, falhas e omissões. Uma falha parcial gera aviso. Se não houver nenhuma confirmação nova ou recente e houver falhas de consulta, a execução falha.
- `primary-facts.mjs` delimita os identificadores, páginas e edições. `primary-parsers.mjs` lê apenas padrões específicos dessas edições. Os valores da verificação editorial inicial em `reviewed-routes.mjs` deixaram de ser importados pelo workflow. Uma página lida que deixou de validar a edição retira os valores da apresentação. Numa falha de ligação conserva-se a data da última consulta, sem renovar a validade. As declarações do organizador e os feeds têm prioridade.
- Cada domínio começa pelo robots.txt. Acesso recusado, ficheiro ausente, instruções desconhecidas, redirecionamentos ou bloqueios suspendem os pedidos ao domínio nessa execução. São respeitadas as restrições gerais e as dirigidas ao CyclingCalendar. O processo espera pelo menos 2,5 segundos entre pedidos, respeita intervalos maiores até 30 segundos, suspende os pedidos se o mínimo exigido exceder esse limite e partilha a página da Madeira. Uma confirmação concluída evita nova consulta durante seis dias. O calendário serve apenas números, ligações e datas, sem divulgar o conteúdo das respostas nos logs.
- Na [Rota das Capelas](https://www.recordepessoal.pt/evento/ixrotadascapelas-maceira) só entra o preço de BTT identificado na secção de valores. A distância é aproximada. A tarifa não comprova existência de vagas nem tem um prazo inventado.
- Para retirar uma edição, remover a referência em `primarySources`, retirar o campo na base de dados e reconstruir o catálogo. Confirmar a lista e o detalhe após expiração da cache.

## Ampliação de 22 de dezembro

- A diretiva Host é uma indicação do domínio preferido. Nunca muda o destino de um pedido nem substitui uma regra de acesso. O [RFC 9309, secção 2.2.4](https://www.rfc-editor.org/rfc/rfc9309.html#section-2.2.4) admite outros registos. O diagnóstico manual robots.yml não acede à base, às páginas de inscrição ou a segredos.
- Nos regulamentos da BikeService, uma cláusula de força maior não é um anúncio de cancelamento. É necessário reconhecer a data e os três percursos de cada edição. Só se apresentam os preços com e sem licença FPC em conjunto, com hora e prazo coincidentes. O filtro e o total usam o preço sem desconto. O preço não garante vagas ou elegibilidade.
- A [Serra da Estrela](https://granfondoserradaestrela.com/) publica dois acumulados e dois totais confirmados pela soma das parcelas. Na [UMPK](https://www.recordepessoal.pt/evento/umpk2027) só se mostra o percurso em quilómetros e as fases com datas completas. O [ACDL](https://desafioacdl.pt/pt/regulamento) dá distâncias e altimetrias aproximadas. Só se lê o preço individual mais baixo por fase, a partir do primeiro dia completo.
- A [114 Gravel](https://114gravelrace.com/pt/regulamento/) identifica os percursos de 2027 como provisórios e o preço final depende da licença. A [ficha do circuito](https://ucigravelworldseries.com/en/elvas/) indica um acumulado diferente. Não publicar.
- A seleção não se expande para listagens, edições futuras ou outros regulamentos do mesmo domínio por associação. Para aumentar a cobertura de forma sustentável, dar prioridade a submissões autorizadas e feeds com licença.

## Rever uma nova fonte

A revisão individual de dezembro de 2026 limita-se aos regulamentos da BikeService, às fichas oficiais dos circuitos UCI, às páginas da Trans Madeira, da Serra da Estrela e do Desafio ACDL e a duas fichas na Recorde Pessoal. Não há licença expressa nestas páginas. Antes de acrescentar ou renovar uma edição, rever as condições aplicáveis, a frequência cumulativa, a dimensão da extração, a finalidade de reutilização e eventuais restrições. O robots.txt é um controlo técnico. Uma resposta positiva não concede direitos. Em caso de dúvida, deixar de fora e procurar autorização. Não expandir a lista por descoberta automática de URLs.

Verificar quem tem poderes para autorizar, a licença ou o acordo, os campos permitidos, o prazo, frequência e finalidade, as condições de atribuição, armazenamento, republicação, histórico e retirada. Verificar os termos e o robots.txt do domínio. O código de evidência remete para documentação privada. Nunca colocar contratos, chaves ou dados pessoais neste repositório. A identificação da fonte no produto inclui uma ligação e data de verificação. Se a licença exigir créditos adicionais, implementá-los antes de ativar.

O ficheiro `approved-race-sources.json` contém uma lista de registos revistos. As opções de parser são `feed`, `mq` e `bairrada`. Os dois últimos validam o formato das páginas específicas com exemplos sintéticos. Nenhum parser habilita por si só um domínio. As bases configuráveis são `written` e `open-license`. O processo verifica a configuração, não consegue verificar a validade de um contrato.

## Verificações editoriais de 22 de dezembro de 2026

Os registos em `reviewed-routes.mjs` documentam a primeira verificação. A tarefa compara o identificador e as datas de início e fim e volta a ler os números na fonte antes de os atualizar.

- No [Raid das Masseiras](https://bikeservice.pt/event/raid-das-masseiras/regulamento-raid-das-masseiras/), o percurso longo diverge da [apresentação](https://bikeservice.pt/event/raid-das-masseiras/inicial-raid-das-masseiras/). Omitido. A tarifa tem um limite de vagas e uma hora de fecho. A aplicação oculta o preço logo no início do dia de fecho para não o apresentar após a hora limite. Não há inferência de data de abertura nem de vagas disponíveis.
- Em [Leiria](https://ucigranfondoworldseries.com/en/granfondo-leiria-region/), o cabeçalho e a descrição do contrarrelógio divergem. Só foram registadas as duas distâncias da corrida de fundo.
- No [Douro](https://ucigranfondoworldseries.com/en/douro/), o [regulamento](https://bikeservice.pt/event/douro-granfondo/regulamento-douro-granfondo/) identifica a edição UCI e a edição local como a mesma prova. Preservam-se o contrarrelógio e o Minifondo. O Minifondo não tem desnível confirmado.
- Na [Trans Madeira](https://trans-madeira.com/), o total publicado refere-se a seis dias. Não se multiplica o desnível médio diário nem se trata o preço de um pacote como uma inscrição simples. A data de verão segue o anúncio e a área de inscrições da edição de 2027.
- Em [Ourique](https://ucigravelworldseries.com/en/ourique-2027/), as duas distâncias correspondem a grupos diferentes para qualificação. A sua apresentação não determina a elegibilidade de cada atleta.
- O [guia da 114 Gravel Race](https://114gravelrace.com/guiatecnica/) ainda indica valores provisórios de 2026. Não os publicar como dados de 2027.

Exemplo fictício de configuração

```json
{
  "eventId": "organizador-exemplo-2027", "day": "2027-05-23",
  "url": "https://example.org/corrida.json", "parser": "feed",
  "basis": "written", "evidence": "doc-2027-01", "robotsReviewed": true,
  "fields": ["km", "gainM", "fees"], "until": "2027-05-23"
}
```

O organizador pode publicar um JSON neste formato. Os valores seguintes são fictícios. Cada desnível pertence à distância na mesma linha. As tarifas são mínimos individuais em cêntimos de euro, válidos durante dias completos em Lisboa. Não incluir descontos condicionais, equipamento, cauções nem preços de equipas. As fases não podem sobrepor-se. Uma inscrição gratuita tem valor zero. Se for desconhecida, omitir a fase.

```json
{
  "version": 1, "eventId": "organizador-exemplo-2027", "day": "2027-05-23",
  "currency": "EUR", "unit": "individual",
  "routes": [{"km": 72.5, "gainM": 920}, {"km": 120}],
  "fees": [{"from": "2027-01-03", "until": "2027-04-30", "cents": 3500}]
}
```

## Enquadramento a rever em cada caso

Uma observação factual pontual difere da reprodução de uma obra ou da extração de uma base de dados. A utilização comercial, o contrato e os direitos sobre a seleção, apresentação e investimento na base têm de ser avaliados em separado. Escalonar os pedidos não resolve a questão de direitos. Ver [CDADC, artigos 1.º e 2.º](https://diariodarepublica.pt/dr/legislacao-consolidada/decreto-lei/1985-34475475-46828675), [Decreto-Lei 122/2000, artigos 12.º e 14.º](https://diariodarepublica.pt/dr/legislacao-consolidada/decreto-lei/2000-124444219), [TJUE C-762/19](https://eur-lex.europa.eu/legal-content/PT/TXT/?uri=CELEX%3A62019CA0762) e [TJUE C-30/14](https://eur-lex.europa.eu/legal-content/PT/ALL/?uri=CELEX%3A62014CA0030).

Mantêm-se fora da nova recolha automática, entre outras, a [Stop and Go](https://stopandgo.net/terms), a [Apedalar](https://apedalar.pt/termos-e-condicoes), a [Cabreira](https://cabreirasolutions.com/aviso-legal/), a [Bairrada](https://www.bairrada150.pt/termos.html) e a [Mountain Quest](https://mountainquest.pt/terms/). Esta decisão técnica não é um parecer sobre a legalidade da recolha mínima já existente.
