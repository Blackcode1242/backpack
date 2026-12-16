# Backpack — Owlbear Rodeo

Inventário visual por personagem, inspirado em inventários espaciais de jogos de sobrevivência. Esta extensão é independente e está preparada para conversar com **Inventário do Mestre**.

## Versão 0.2.1

- Atualiza a identificação da extensão para que o Owlbear reconheça a nova versão e recarregue os arquivos publicados.
- Visual inspirado nos inventários de Resident Evil: grade escura em células, moldura de couro, lona ou aço, destaque no item selecionado.
- Tela cheia mostra apenas a mochila e o painel de inspeção, com um botão para fechar (ou `Esc`).
- Adicionar item, configurar a mochila e escolher qual mochila o Mestre acessa ficam no painel da extensão.
- Animação de abertura da mochila (tampa, grade e itens).
- Cada clique em girar gira o item 90° (0 → 90 → 180 → 270 → 0) com animação; a proporção da imagem nunca é alterada. Atalho: `R`.
- A grade sempre cabe dentro da moldura, em qualquer tamanho de janela.
- Inspeção com zoom (botões, roda do mouse e arrastar) e botão **Ampliar** para ver o item em tela cheia.
- O Mestre pode passar um item (ou parte de uma pilha) para qualquer outro inventário, inclusive o dele.
- Arrastar mostra onde o item vai encaixar (verde = livre, vermelho = ocupado).

## Armazenamento e sincronização

Os inventários ficam nos **metadados da sala** (`com.blackcode1242.backpack/inv/<id do jogador>`), em formato compacto, e sobrevivem a recarregar a página e a reconectar. Cada navegador também guarda uma cópia local; se a sala estiver sem espaço, a cópia local continua valendo e a extensão avisa.

- O Mestre lê e altera qualquer mochila diretamente, inclusive de jogadores offline.
- Jogadores só alteram a própria mochila.
- Mochilas da versão antiga (metadados do jogador) são migradas automaticamente na primeira abertura.
- O Owlbear limita os metadados da sala a **16 KB no total, compartilhados com todas as extensões**. Descrições longas e muitos itens consomem esse espaço.

## Contrato de integração com Inventário do Mestre

A extensão escuta o canal `com.inventario.mestre/backpack-delivery`. O banco de itens deverá enviar uma mensagem broadcast para o jogador escolhido com este formato:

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

A imagem é referenciada por URL; bytes de imagem nunca são colocados nos metadados. O botão **Enviar à mochila** do repositório `itens-e-inventarios` já transmite nome, descrição, imagem, dimensões, quantidade e permissão de rotação para o jogador escolhido. A descrição rica do banco é convertida em texto simples ao chegar à Backpack. Campos personalizados, notas e peso não são importados automaticamente: o Mestre pode acrescentar manualmente o que quiser à descrição do item na Backpack.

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
