# Estimativas de carro

Dados de estradas © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), extrato de [Portugal da Geofabrik](https://download.geofabrik.de/europe/portugal.html) de dezembro de 2026, MD5 `0f4433a1cf089b8027e5a1bf670cad34`. A tabela pública de distâncias está disponível ao abrigo da [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Referências de localidades em `app/utils/ptPlaces.js` provenientes de [GeoNames](https://www.geonames.org/) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)).

Cada célula contém a distância de ida em centenas de metros, inteiro de 16 bits little-endian. A linha indica a origem e a coluna indica o destino. Ambas seguem a ordem de `places`. Zero indica ausência de estimativa, incluindo quando as localidades coincidem. GraphHopper 11.0 usa o perfil de carro, sem ferries, sem trânsito em tempo real e sem custos de viragem. O extrato só inclui Portugal. Percursos que normalmente atravessariam Espanha podem ser mais longos. São aproximações entre localidades para planeamento, sem indicação do ponto exato da partida.

## Atualização fora da Vercel

Usar JDK 21, GraphHopper Web 11.0 do Maven Central em `.qa-tools/routing.jar` e um extrato verificado em `.qa-tools/portugal.osm.pbf`. Usar uma pasta de grafo nova para cada extrato ou alteração de perfil. O grafo em `.qa-tools/car-graph` é reutilizado se já existir.

```powershell
node --input-type=module -e "import {places} from './app/utils/ptPlaces.js';import fs from 'node:fs';fs.writeFileSync('.qa-tools/points.csv',places.map(r=>r.slice(1,3).join(',')).join('\n'))"
javac -cp .qa-tools/routing.jar -d .qa-tools maintenance/RoadMatrix.java
java -Xmx4g -XX:ActiveProcessorCount=3 -cp ".qa-tools;.qa-tools/routing.jar" RoadMatrix
```

Confirmar a cobertura e trajetos de amostra nos dois sentidos. Copiar `.qa-tools/roads.bin` para `public/roads-<8 primeiros caracteres do SHA-256 em minúsculas>.bin`. Atualizar `roadAsset`, a data, o MD5 do extrato e as verificações de `tests/trip-distance.test.mjs`. Os pontos e o grafo de trabalho ficam fora do Git. O navegador só obtém a tabela após a seleção da origem.
