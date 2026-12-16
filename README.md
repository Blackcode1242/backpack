# Backpack — Owlbear Rodeo

Inventário visual por personagem, inspirado em inventários espaciais de jogos de sobrevivência. Esta extensão é independente e está preparada para conversar com **Inventário do Mestre**.

## Primeira versão — 0.1.0

- Mochilas: Aventureiro, Tática e Maleta rígida.
- Grade configurável (padrão 8 × 8, até 16 × 16).
- Itens com dimensões próprias, rotação em 90°, validação de colisão e encaixe automático.
- Inventário individual nos metadados do próprio jogador.
- O Mestre pode visualizar e administrar inventários de jogadores conectados.
- Jogadores podem arrastar e girar seus próprios itens; não podem cadastrar ou remover objetos.
- Tela de inspeção e efeitos de hover.
- Interface responsiva e opção de abrir em tela cheia.

## Armazenamento e sincronização

A página de segundo plano da extensão fica ativa enquanto o Backpack está habilitado na sala, mesmo quando a janela visual está fechada. Ela recebe entregas e comandos e atualiza os metadados do jogador. O estado de cada inventário é salvo em `OBR.player.getMetadata()/setMetadata()`, sob a chave `com.blackcode1242.backpack/inventory`. A sala guarda apenas configurações futuras e não recebe os inventários completos.

Para alterar o inventário de outra pessoa, o Mestre envia um comando pelo broadcast; o cliente do destinatário valida que a mensagem veio de um Mestre conectado e grava a alteração no próprio metadado. O inventário não fica em uma única estrutura global de 16 KB. As mensagens de broadcast são pequenas operações (adicionar, mover, girar, remover ou configurar), não cópias completas da mochila.

No primeiro protótipo, o Mestre administra jogadores conectados à sala. Entregas para jogadores desconectados e uma fila persistente ficam fora deste primeiro marco.

## Contrato de integração com Inventário do Mestre

A extensão já escuta o canal `com.inventario.mestre/backpack-delivery`. O banco de itens deverá enviar uma mensagem broadcast para o jogador escolhido com este formato:

```ts
{
  targetPlayerId: string,
  item: {
    id: string,
    nome: string,
    descricao?: string,
    img?: string,
    icone?: string,
    width?: number,
    height?: number,
    allowRotation?: boolean,
    qtd?: number
  }
}
```

A imagem é referenciada por URL; bytes de imagem nunca são colocados nos metadados. A integração de envio no repositório `itens-e-inventarios` será adicionada em uma alteração própria depois da validação deste núcleo.

## Desenvolvimento local

```bash
npm install
npm run dev
```

Adicione no Owlbear a URL de desenvolvimento:

`http://localhost:5173/manifest-local.json`

Validação:

```bash
npm run typecheck
npm test
npm run build
```

## Publicação

O GitHub Actions compila e publica `dist/` no GitHub Pages ao atualizar `main`. Depois de habilitar **Settings → Pages → Build and deployment → GitHub Actions**, instale esta URL no Owlbear:

`https://blackcode1242.github.io/backpack/manifest.json`

A interação em uma mesa real do Owlbear ainda precisa ser validada manualmente.
