import type {
  Flashcard,
  MindMap,
  PodcastEpisode,
  QuizSet,
  ReviewSession,
  StudyNotebook,
  StudySource,
} from '../types/study';

export interface NotebookBundle {
  notebook: StudyNotebook;
  sources: StudySource[];
  quizzes: QuizSet[];
  flashcards: Flashcard[];
  mindMap: MindMap | null;
  podcasts: PodcastEpisode[];
  reviews: ReviewSession[];
}

export function createSeedNotebooks(referenceDate: Date = new Date()): NotebookBundle[] {
  const isoNow = referenceDate.toISOString();
  const inOneDay = new Date(referenceDate.getTime() + 86_400_000);
  inOneDay.setHours(10, 0, 0, 0);
  const inOneDayEnd = new Date(inOneDay.getTime() + 45 * 60_000);

  const inThreeDays = new Date(referenceDate.getTime() + 3 * 86_400_000);
  inThreeDays.setHours(14, 30, 0, 0);
  const inThreeDaysEnd = new Date(inThreeDays.getTime() + 45 * 60_000);

  const dueNowIso = new Date(referenceDate.getTime() - 3_600_000).toISOString();
  const futureIso = new Date(referenceDate.getTime() + 6 * 86_400_000).toISOString();

  const nb1Id = 'nb-neurociencia-aprendizado';
  const nb2Id = 'nb-sistemas-distribuidos';

  return [
    {
      notebook: {
        id: nb1Id,
        title: 'Neurociência da Memória e Aprendizado Ativo',
        subject: 'Ciências Cognitivas',
        summaryMarkdown: `## Visão Geral do Material

A consolidação da memória humana depende da transição de traços neurais lábeis no **hipocampo** para redes distribuídas no **neocórtex**. Diferente da releitura passiva — que gera apenas fluência ilusória —, técnicas de recuperação ativa (*active recall*) e espaçamento temporal fortalecem a potenciação de longo prazo (LTP).

### Pilares da Retenção Duradoura

1. **Efeito de Testagem (Testing Effect)**: Recuperar uma informação da memória sob esforço moderado reorganiza as rotas sinápticas e reduz drasticamente a curva do esquecimento de Ebbinghaus.
2. **Repetição Espaçada (Algoritmo SM-2)**: Revisar o conteúdo exatamente quando a probabilidade de esquecimento se aproxima do limiar crítico maximiza o ganho por minuto estudado.
3. **Prática Intercalada e Elaboração**: Alternar subtópicos relacionados e explicar conceitos com palavras próprias (Método Feynman) expõe lacunas conceituais antes da prova.

### Síntese em Formato Cornell

- **Consolidação sináptica**: Ocorre nas primeiras horas após o estudo e é amplificada pelo sono profundo (ondas lentas).
- **Codificação dual**: Combinar texto estruturado, áudio conversacional (podcasts) e organização espacial (mapas mentais) ativa vias verbais e visuoespaciais simultaneamente.`,
        feynmanSummary:
          'Imagine que seu cérebro é uma floresta. Ler um resumo várias vezes é como olhar uma foto da trilha: parece familiar, mas você não abre caminho nenhum. Quando você se testa com perguntas difíceis e explica o assunto em voz alta sem consultar as notas, você realmente caminha pela trilha — e cada revisão espaçada transforma a trilha em uma estrada asfaltada.',
        keyTakeaways: [
          'Releitura passiva cria ilusão de competência; recuperação ativa gera retenção real.',
          'Revisões espaçadas em D+1, D+3 e D+7 estabilizam a memória no neocórtex.',
          'Explicar em linguagem simples (Método Feynman) revela lacunas imediatamente.',
          'Alternar áudio, mapas visuais e questionários ativa codificação dual.',
        ],
        updatedAtIso: isoNow,
      },
      sources: [
        {
          id: 'src-neuro-pdf',
          notebookId: nb1Id,
          title: 'Aula 04 — Consolidação Sináptica e Curva do Esquecimento.pdf',
          sourceType: 'pdf',
          content:
            'A curva do esquecimento descrita por Hermann Ebbinghaus demonstra que sem revisão ativa perdemos cerca de 70% do conteúdo em 24 horas. A potenciação de longo prazo (LTP) no hipocampo exige estímulos espaçados e recuperação ativa. O sono REM e o sono de ondas lentas consolidam memórias declarativas no neocórtex. A teoria da codificação dual de Allan Paivio mostra que unir representações verbais e espaciais aumenta a recuperação.',
          wordCount: 68,
          createdAtIso: isoNow,
        },
        {
          id: 'src-neuro-slides',
          notebookId: nb1Id,
          title: 'Slides — Metodologias Thea & Feynman na Prática.pptx',
          sourceType: 'slides',
          content:
            'Slide 1: Estudo Ativo vs Passivo. Slide 2: O algoritmo SM-2 ajusta o intervalo conforme o fator de facilidade (EF >= 1.3). Slide 3: Flashcards devem testar um conceito atômico por vez. Slide 4: Intercalar disciplinas evita fadiga e melhora discriminação de padrões.',
          wordCount: 44,
          createdAtIso: isoNow,
        },
      ],
      quizzes: [
        {
          id: 'quiz-neuro-1',
          notebookId: nb1Id,
          title: 'Diagnóstico: Memória e Retenção',
          difficulty: 'intermediario',
          lastScore: -1,
          totalQuestions: 3,
          createdAtIso: isoNow,
          questions: [
            {
              id: 'q1',
              question:
                'Por que a releitura repetida de um PDF costuma gerar falsa sensação de domínio?',
              options: [
                'Porque aumenta a familiaridade perceptiva sem exigir recuperação ativa da memória.',
                'Porque bloqueia a síntese de proteínas no neocórtex durante a vigília.',
                'Porque elimina a necessidade de sono de ondas lentas.',
                'Porque converte memória declarativa diretamente em memória procedural.',
              ],
              correctIndex: 0,
              explanation:
                'A fluência de leitura faz o cérebro confundir reconhecimento visual com capacidade de evocar a resposta sem apoio.',
              conceptTag: 'Efeito de Testagem',
              hint: 'Pense na diferença entre reconhecer um texto na página e lembrar dele com o livro fechado.',
            },
            {
              id: 'q2',
              question:
                'Qual estrutura cerebral atua como ponte temporária antes da consolidação definitiva no neocórtex?',
              options: ['Cerebelo', 'Hipocampo', 'Bulbo raquidiano', 'Tálamo lateral'],
              correctIndex: 1,
              explanation:
                'O hipocampo coordena a indexação inicial das memórias declarativas até que sejam transferidas gradualmente para redes neocorticais.',
              conceptTag: 'Neuroanatomia',
              hint: 'É a região do lobo temporal medial famosa por indexar novas memórias declarativas durante o sono.',
            },
            {
              id: 'q3',
              question:
                'Segundo a teoria da codificação dual, o que potencializa o aprendizado de um material denso?',
              options: [
                'Estudar apenas com texto corrido em fonte monoespaçada.',
                'Unir explicações verbais/áudio com representações visuais e espaciais.',
                'Revisar todo o conteúdo em uma única maratona de 6 horas.',
                'Evitar pausas entre blocos de leitura.',
              ],
              correctIndex: 1,
              explanation:
                'A combinação de canais verbais (resumo/podcast) e visuais (mapa mental) cria múltiplos caminhos de recuperação.',
              conceptTag: 'Codificação Dual',
              hint: 'O nome "codificação dual" se refere a ativar dois canais sensoriais/cognitivos diferentes ao mesmo tempo.',
            },
          ],
        },
      ],
      flashcards: [
        {
          id: 'fc-neuro-1',
          notebookId: nb1Id,
          front: 'O que é o Efeito de Testagem (Testing Effect)?',
          back: 'É o fenômeno em que tentar recuperar ativamente uma informação da memória fortalece muito mais a retenção de longo prazo do que reler o mesmo conteúdo passivamente.',
          easeFactor: 2.5,
          intervalDays: 1,
          repetitions: 0,
          nextReviewIso: dueNowIso,
        },
        {
          id: 'fc-neuro-2',
          notebookId: nb1Id,
          front: 'Como funciona a Técnica Feynman em 4 passos?',
          back: '1) Escolha um conceito; 2) Explique-o em linguagem simples como para uma criança; 3) Identifique onde travou e volte às fontes; 4) Simplifique e crie analogias.',
          easeFactor: 2.5,
          intervalDays: 1,
          repetitions: 0,
          nextReviewIso: dueNowIso,
        },
        {
          id: 'fc-neuro-3',
          notebookId: nb1Id,
          front: 'Qual é o papel do sono de ondas lentas na memória?',
          back: 'Reativar padrões hipocampais durante o sono profundo para transferir e consolidar memórias declarativas no neocórtex.',
          easeFactor: 2.6,
          intervalDays: 6,
          repetitions: 2,
          nextReviewIso: futureIso,
        },
      ],
      mindMap: {
        id: 'mm-neuro-1',
        notebookId: nb1Id,
        rootTitle: 'Aprendizado Acelerado',
        updatedAtIso: isoNow,
        nodes: [
          {
            id: 'n-root',
            parentId: null,
            label: 'Aprendizado Acelerado',
            summary: 'Modelo integrado de retenção por conteúdo (NotebookLM + Thea).',
            depth: 0,
            category: 'core',
          },
          {
            id: 'n-1',
            parentId: 'n-root',
            label: 'Bases Neurais',
            summary: 'Transferência hipocampo -> neocórtex e LTP.',
            depth: 1,
            category: 'concept',
          },
          {
            id: 'n-1a',
            parentId: 'n-1',
            label: 'Potenciação (LTP)',
            summary: 'Fortalecimento sináptico após disparos repetidos e espaçados.',
            depth: 2,
            category: 'detail',
          },
          {
            id: 'n-1b',
            parentId: 'n-1',
            label: 'Sono Profundo',
            summary: 'Consolida traços declarativos durante ondas lentas.',
            depth: 2,
            category: 'detail',
          },
          {
            id: 'n-2',
            parentId: 'n-root',
            label: 'Recuperação Ativa',
            summary: 'Testes adaptativos e flashcards atômicos.',
            depth: 1,
            category: 'concept',
          },
          {
            id: 'n-2a',
            parentId: 'n-2',
            label: 'Algoritmo SM-2',
            summary: 'Ajusta intervalos em D+1, D+3, D+7 conforme facilidade.',
            depth: 2,
            category: 'application',
          },
          {
            id: 'n-3',
            parentId: 'n-root',
            label: 'Codificação Dual',
            summary: 'Integração entre áudio conversacional, texto e mapas visuais.',
            depth: 1,
            category: 'concept',
          },
          {
            id: 'n-3a',
            parentId: 'n-3',
            label: 'Método Feynman',
            summary: 'Ensinar de forma simples para revelar lacunas.',
            depth: 2,
            category: 'application',
          },
        ],
      },
      podcasts: [
        {
          id: 'pod-neuro-1',
          notebookId: nb1Id,
          title: 'Episódio 1: Por que reler não funciona (e o que usar no lugar)',
          durationSeconds: 75,
          createdAtIso: isoNow,
          scriptLines: [
            {
              speaker: 'Ana',
              text: 'Bem-vindos ao Caderno Vivo! Hoje vamos desvendar por que você pode ler um PDF três vezes e ainda travar na hora da prova.',
            },
            {
              speaker: 'Lucas',
              text: 'Isso acontece por causa da ilusão de fluência. O cérebro reconhece as palavras da página, mas nunca treinou buscar aquela resposta do zero.',
            },
            {
              speaker: 'Ana',
              text: 'E é aí que entram os ciclos de repetição espaçada e o método Feynman: você troca a leitura passiva por esforço ativo focado.',
            },
            {
              speaker: 'Lucas',
              text: 'Exato! Quando você responde a um questionário logo após revisar um mapa mental, o hipocampo recebe o sinal claro de que aquela informação importa.',
            },
          ],
        },
      ],
      reviews: [
        {
          id: 'rev-neuro-1',
          notebookId: nb1Id,
          title: 'Revisão D+1: Neurociência da Memória',
          startIso: inOneDay.toISOString(),
          endIso: inOneDayEnd.toISOString(),
          status: 'planned',
        },
        {
          id: 'rev-neuro-2',
          notebookId: nb1Id,
          title: 'Revisão D+3: Prática Feynman + Quiz',
          startIso: inThreeDays.toISOString(),
          endIso: inThreeDaysEnd.toISOString(),
          status: 'planned',
        },
      ],
    },
    {
      notebook: {
        id: nb2Id,
        title: 'Sistemas Distribuídos e Consenso Raft',
        subject: 'Engenharia de Software',
        summaryMarkdown: `## Fundamentos de Consenso Distribuído

Em sistemas distribuídos tolerantes a falhas, manter o estado replicado consistente diante de partições de rede exige algoritmos determinísticos como o **Raft**. Diferente do Paxos clássico, o Raft decompõe o problema em eleição de líder, replicação de log e segurança.

### Pontos Críticos de Arquitetura

1. **Eleição de Líder com Timeouts Aleatórios**: Evita empates perpétuos (*split votes*) quando múltiplos nós se tornam candidatos ao mesmo tempo.
2. **Termos Monotônicos (*Terms*)**: Funcionam como relógio lógico para detectar líderes obsoletos após partições de rede.
3. **Commit por Maioria (Quórum)**: Uma entrada de log só é confirmada após ser replicada na maioria dos nós ($\\lfloor N/2 \\rfloor + 1$).`,
        feynmanSummary:
          'Pense em um grupo de colegas decidindo onde almoçar pelo WhatsApp quando a internet de alguns cai. O Raft elege um único organizador por rodada (termo). Só vale o pedido que a maioria confirmou por escrito — assim, quem ficou sem sinal não consegue aprovar um pedido diferente quando voltar.',
        keyTakeaways: [
          'Raft divide consenso em eleição de líder, replicação de log e segurança.',
          'Quórum exige maioria simples (N/2 + 1) para comprometer entradas.',
          'Timeouts aleatórios quebram simetria e evitam eleições empatadas.',
        ],
        updatedAtIso: isoNow,
      },
      sources: [
        {
          id: 'src-raft-1',
          notebookId: nb2Id,
          title: 'Notas de Aula — Teorema CAP e Protocolo Raft.md',
          sourceType: 'markdown',
          content:
            'O Teorema CAP afirma que durante uma partição de rede (P), um sistema distribuído precisa escolher entre Consistência (C) e Disponibilidade (A). O Raft prioriza consistência linearizável (CP) usando um líder único por termo lógico.',
          wordCount: 37,
          createdAtIso: isoNow,
        },
      ],
      quizzes: [
        {
          id: 'quiz-raft-1',
          notebookId: nb2Id,
          title: 'Checagem Rápida: Protocolo Raft',
          difficulty: 'basico',
          lastScore: -1,
          totalQuestions: 2,
          createdAtIso: isoNow,
          questions: [
            {
              id: 'rq1',
              question: 'Em um cluster Raft com 5 nós, qual é o quórum mínimo para confirmar uma escrita?',
              options: ['2 nós', '3 nós', '4 nós', '5 nós'],
              correctIndex: 1,
              explanation: 'A maioria simples de 5 é floor(5/2) + 1 = 3 nós.',
              conceptTag: 'Quórum',
              hint: 'Calcule qual é a menor quantidade que representa mais da metade de 5 nós.',
            },
            {
              id: 'rq2',
              question: 'Qual mecanismo o Raft usa para evitar empates repetidos durante eleições?',
              options: [
                'Timeouts de eleição aleatórios por nó',
                'Ordem alfabética de endereços IP',
                'Votação manual pelo operador',
                'Desligamento automático de seguidores',
              ],
              correctIndex: 0,
              explanation:
                'Timeouts aleatórios fazem com que um candidato peça votos antes dos demais, quebrando a simetria.',
              conceptTag: 'Eleição de Líder',
              hint: 'Pense em como fazer dois nós não iniciarem uma candidatura exatamente no mesmo milissegundo.',
            },
          ],
        },
      ],
      flashcards: [
        {
          id: 'fc-raft-1',
          notebookId: nb2Id,
          front: 'Quais são os 3 estados possíveis de um nó no protocolo Raft?',
          back: 'Follower (Seguidor), Candidate (Candidato) e Leader (Líder).',
          easeFactor: 2.5,
          intervalDays: 1,
          repetitions: 0,
          nextReviewIso: dueNowIso,
        },
      ],
      mindMap: {
        id: 'mm-raft-1',
        notebookId: nb2Id,
        rootTitle: 'Consenso Raft',
        updatedAtIso: isoNow,
        nodes: [
          {
            id: 'r-root',
            parentId: null,
            label: 'Consenso Raft',
            summary: 'Replicação determinística de máquina de estados.',
            depth: 0,
            category: 'core',
          },
          {
            id: 'r-1',
            parentId: 'r-root',
            label: 'Eleição de Líder',
            summary: 'Heartbeats e timeouts aleatórios por termo.',
            depth: 1,
            category: 'concept',
          },
          {
            id: 'r-2',
            parentId: 'r-root',
            label: 'Replicação de Log',
            summary: 'AppendEntries RPC garante ordem idêntica.',
            depth: 1,
            category: 'concept',
          },
          {
            id: 'r-3',
            parentId: 'r-root',
            label: 'Quórum (N/2 + 1)',
            summary: 'Garante interseção entre maiorias consecutivas.',
            depth: 1,
            category: 'application',
          },
        ],
      },
      podcasts: [],
      reviews: [],
    },
  ];
}
