# Percursos e tarifas individuais

A recolha mínima existente e os novos dados têm regras independentes. A configuração predefinida dos novos pedidos externos está vazia. O formulário /organizador também aceita distâncias, D+ e fases de inscrição declarados pelo próprio organizador. Exige autorização expressa e revisão administrativa antes de gravar os valores na prova.

## Publicação

- O workflow `scraper.yml` usa o ambiente `scraper-production` em master. A etapa semanal e a execução manual `facts` validam os testes antes de consultar as referências. A execução manual não executa os outros scrapers.
- Só o processo Node no GitHub lê as páginas externas. Escreve diretamente na base de dados e reconstrói o catálogo quando existe uma alteração. A Vercel serve a lista e o detalhe pelos caminhos existentes. A comparação e os filtros de percursos correm no navegador.
- Cada referência corresponde a uma edição, URL HTTPS pública sem parâmetros e campos delimitados. O processo não segue redirecionamentos nem lê GPX, cartazes, listas de atletas ou documentos. Não solicita dados de utilizadores. Após uma falha, não tenta outros endereços do mesmo domínio nessa execução.
- Uma edição com data apenas aproximada fica excluída. O processo não substitui uma declaração do organizador. Dados automáticos sem confirmação recente deixam de entrar na interface após nove dias. Não confundir o dia em que a página foi consultada com uma confirmação de vagas.
- A verificação editorial pontual em `reviewed-routes.mjs` conserva a data da consulta e só preenche um campo vazio na edição exata. Não faz pedidos de rede à fonte. Para retirar uma verificação, remover primeiro a entrada e retirar o campo da edição na base de dados. Reconstruir o catálogo e verificar o detalhe e a lista após expiração de cache.

## Rever uma nova fonte

Verificar quem tem poderes para autorizar, a licença ou o acordo, os campos permitidos, o prazo, frequência e finalidade, as condições de atribuição, armazenamento, republicação, histórico e retirada. Verificar os termos e o robots.txt do domínio. O código de evidência remete para documentação privada. Nunca colocar contratos, chaves ou dados pessoais neste repositório. A identificação da fonte no produto inclui uma ligação e data de verificação. Se a licença exigir créditos adicionais, implementá-los antes de ativar.

O ficheiro `approved-race-sources.json` contém uma lista de registos revistos. As opções de parser são `feed`, `mq` e `bairrada`. Os dois últimos validam o formato das páginas específicas com exemplos sintéticos. Nenhum parser habilita por si só um domínio. As bases configuráveis são `written` e `open-license`. O processo verifica a configuração, não consegue verificar a validade de um contrato.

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
