import React, { useMemo, useRef, useState } from 'react';
import { Download, Maximize2, Plus, RefreshCw, ZoomIn, ZoomOut } from 'lucide-react';
import type { MindMap, MindMapNode } from '../types/study';

interface MindMapViewProps {
  notebookId: string;
  notebookTitle: string;
  hasSources: boolean;
  mindMap: MindMap | null;
  onGenerateMindMap: () => Promise<void>;
  onSaveMindMap: (updated: MindMap) => void;
}

interface PositionedNode {
  node: MindMapNode;
  x: number;
  y: number;
}

const NODE_STYLE_BY_CATEGORY = {
  core: {
    fill: 'url(#mm-grad-core)',
    stroke: '#1e40af',
    lip: '#1e3a8a',
    edge: '#2563eb',
    text: '#ffffff',
    badgeLabel: 'Tema Central',
    badgeClass: 'text-blue-800',
  },
  concept: {
    fill: 'url(#mm-grad-concept)',
    stroke: '#0d9488',
    lip: '#0f766e',
    edge: '#14b8a6',
    text: '#0f172a',
    badgeLabel: 'Ramo Principal',
    badgeClass: 'text-teal-700',
  },
  detail: {
    fill: 'url(#mm-grad-detail)',
    stroke: '#d97706',
    lip: '#b45309',
    edge: '#f59e0b',
    text: '#0f172a',
    badgeLabel: 'Detalhe',
    badgeClass: 'text-amber-700',
  },
  application: {
    fill: 'url(#mm-grad-app)',
    stroke: '#ea580c',
    lip: '#c2410c',
    edge: '#f97316',
    text: '#0f172a',
    badgeLabel: 'Aplicação',
    badgeClass: 'text-orange-700',
  },
} as const;

export function MindMapView({
  notebookId,
  notebookTitle,
  hasSources,
  mindMap,
  onGenerateMindMap,
  onSaveMindMap,
}: MindMapViewProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    mindMap?.nodes[0]?.id ?? null
  );
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [newLabel, setNewLabel] = useState('');
  const [newSummary, setNewSummary] = useState('');

  const layout = useMemo(() => {
    if (!mindMap || mindMap.nodes.length === 0) {
      return { items: [] as PositionedNode[], width: 760, height: 480 };
    }

    const nodes = mindMap.nodes;
    const root = nodes.find((n) => n.parentId === null) ?? nodes[0];
    const childrenMap = new Map<string, MindMapNode[]>();

    for (const n of nodes) {
      if (n.id === root.id) continue;
      const pid = n.parentId ?? root.id;
      const list = childrenMap.get(pid) ?? [];
      list.push(n);
      childrenMap.set(pid, list);
    }

    const level1 = childrenMap.get(root.id) ?? [];
    const totalLeaves = level1.reduce(
      (sum, c) => sum + Math.max(1, (childrenMap.get(c.id) ?? []).length),
      0
    );

    const rowHeight = 76;
    const height = Math.max(460, totalLeaves * rowHeight + 80);
    const width = 760;

    const positioned: PositionedNode[] = [];
    positioned.push({ node: root, x: 110, y: height / 2 });

    let leafCursor = 0;
    for (const c1 of level1) {
      const c2List = childrenMap.get(c1.id) ?? [];
      const span = Math.max(1, c2List.length);
      const startY = ((leafCursor + span / 2) / Math.max(1, totalLeaves)) * (height - 80) + 40;
      positioned.push({ node: c1, x: 375, y: startY });

      c2List.forEach((c2, idx) => {
        const y2 = ((leafCursor + idx + 0.5) / Math.max(1, totalLeaves)) * (height - 80) + 40;
        positioned.push({ node: c2, x: 645, y: y2 });
      });

      leafCursor += span;
    }

    return { items: positioned, width, height };
  }, [mindMap]);

  const posById = useMemo(() => {
    const map = new Map<string, PositionedNode>();
    for (const item of layout.items) {
      map.set(item.node.id, item);
    }
    return map;
  }, [layout]);

  const selectedNode =
    mindMap?.nodes.find((n) => n.id === selectedNodeId) ?? mindMap?.nodes[0] ?? null;

  const handleRegenerate = async () => {
    setErrorMsg(null);
    setIsGenerating(true);
    try {
      await onGenerateMindMap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao gerar mapa mental.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAddChildNode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLabel.trim()) return;
    const baseMap: MindMap = mindMap ?? {
      id: `mm-${Date.now()}`,
      notebookId,
      rootTitle: notebookTitle,
      updatedAtIso: new Date().toISOString(),
      nodes: [
        {
          id: 'root',
          parentId: null,
          label: notebookTitle,
          summary: 'Conceito central',
          depth: 0,
          category: 'core',
        },
      ],
    };

    if (baseMap.nodes.length >= 40) return;

    const parent = selectedNode ?? baseMap.nodes[0];
    const created: MindMapNode = {
      id: `node-${Date.now()}`,
      parentId: parent.id,
      label: newLabel.trim().slice(0, 80),
      summary: newSummary.trim().slice(0, 320) || 'Subtópico adicionado pelo estudante.',
      depth: Math.min(2, parent.depth + 1),
      category: parent.depth === 0 ? 'concept' : 'application',
    };

    onSaveMindMap({
      ...baseMap,
      updatedAtIso: new Date().toISOString(),
      nodes: [...baseMap.nodes, created],
    });
    setSelectedNodeId(created.id);
    setNewLabel('');
    setNewSummary('');
  };

  const handleDownloadSvg = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const svgString = serializer.serializeToString(svgRef.current);
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mapa-mental-${notebookId}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="card-3d rounded-2xl p-5 bg-gradient-to-r from-white via-teal-50/50 to-emerald-50/60 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-teal-700 tabular-nums">
            {mindMap ? `${mindMap.nodes.length} nós conceituais interativos` : 'Mapa conceitual'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 mt-1">
            Mapa Mental Inteligente
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Explore cores por camada (Tema Central · Ramos · Detalhes · Aplicações) e conecte novas ideias.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={isGenerating || !hasSources}
            onClick={handleRegenerate}
            className="btn-3d-emerald inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`} aria-hidden="true" />
            {isGenerating ? 'Mapeando...' : 'Gerar Mapa com IA'}
          </button>

          {mindMap && (
            <button
              type="button"
              onClick={handleDownloadSvg}
              className="btn-3d-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Baixar SVG
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <p className="p-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl">
          {errorMsg}
        </p>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 card-3d rounded-2xl overflow-hidden flex flex-col">
          <div className="px-4 py-2.5 border-b border-slate-200/80 bg-gradient-to-r from-slate-50 to-teal-50/40 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700">
              Clique em qualquer bloco colorido para inspecionar ou expandir
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Diminuir zoom"
                onClick={() => setZoom((z) => Math.max(0.65, Math.round((z - 0.15) * 100) / 100))}
                className="p-1.5 text-slate-600 hover:text-slate-900 rounded"
              >
                <ZoomOut className="w-4 h-4" aria-hidden="true" />
              </button>
              <span className="text-xs font-mono text-slate-600 tabular-nums px-1">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                aria-label="Aumentar zoom"
                onClick={() => setZoom((z) => Math.min(1.5, Math.round((z + 0.15) * 100) / 100))}
                className="p-1.5 text-slate-600 hover:text-slate-900 rounded"
              >
                <ZoomIn className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Resetar zoom"
                onClick={() => setZoom(1)}
                className="p-1.5 text-slate-600 hover:text-slate-900 rounded"
              >
                <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="overflow-auto p-4 canvas-dot-grid min-h-[460px]">
            {mindMap && layout.items.length > 0 ? (
              <svg
                ref={svgRef}
                width={zoom === 1 ? '100%' : layout.width * zoom}
                height={layout.height * zoom}
                viewBox={`0 0 ${layout.width} ${layout.height}`}
                className="mx-auto block max-w-full"
                data-testid="mindmap-svg"
              >
                <defs>
                  <linearGradient id="mm-grad-core" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#2563eb" />
                    <stop offset="100%" stopColor="#1e3a8a" />
                  </linearGradient>
                  <linearGradient id="mm-grad-concept" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#f0fdfa" />
                    <stop offset="100%" stopColor="#ccfbf1" />
                  </linearGradient>
                  <linearGradient id="mm-grad-detail" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#fffbeb" />
                    <stop offset="100%" stopColor="#fef3c7" />
                  </linearGradient>
                  <linearGradient id="mm-grad-app" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#fff7ed" />
                    <stop offset="100%" stopColor="#ffedd5" />
                  </linearGradient>
                  <filter id="mm-node-shadow" x="-12%" y="-18%" width="124%" height="145%">
                    <feDropShadow dx="0" dy="3.5" stdDeviation="2.8" floodColor="#1e293b" floodOpacity="0.14" />
                  </filter>
                </defs>

                {layout.items.map(({ node, x, y }) => {
                  if (!node.parentId) return null;
                  const parent = posById.get(node.parentId);
                  if (!parent) return null;
                  const startX = parent.x + 88;
                  const endX = x - 88;
                  const midX = (startX + endX) / 2;
                  const palette =
                    NODE_STYLE_BY_CATEGORY[node.category] ?? NODE_STYLE_BY_CATEGORY.concept;
                  const isHighlighted =
                    selectedNode?.id === node.id || selectedNode?.id === parent.node.id;
                  return (
                    <path
                      key={`edge-${node.id}`}
                      d={`M ${startX} ${parent.y} C ${midX} ${parent.y}, ${midX} ${y}, ${endX} ${y}`}
                      fill="none"
                      stroke={palette.edge}
                      strokeOpacity={isHighlighted ? 0.95 : 0.55}
                      strokeWidth={isHighlighted ? 3 : 2.25}
                    />
                  );
                })}

                {layout.items.map(({ node, x, y }) => {
                  const isSelected = selectedNode?.id === node.id;
                  const isCore = node.depth === 0;
                  const palette =
                    NODE_STYLE_BY_CATEGORY[isCore ? 'core' : node.category] ??
                    NODE_STYLE_BY_CATEGORY.concept;

                  return (
                    <g
                      key={node.id}
                      transform={`translate(${x}, ${y})`}
                      onClick={() => setSelectedNodeId(node.id)}
                      className="cursor-pointer"
                      role="button"
                      tabIndex={0}
                      aria-label={node.label}
                      filter="url(#mm-node-shadow)"
                    >
                      <rect
                        x={-88}
                        y={-20}
                        width={176}
                        height={46}
                        rx={11}
                        fill={palette.lip}
                      />
                      <rect
                        x={-88}
                        y={-23}
                        width={176}
                        height={46}
                        rx={11}
                        fill={palette.fill}
                        stroke={palette.stroke}
                        strokeWidth={isSelected ? 2.5 : 1.5}
                      />
                      <text
                        x={0}
                        y={4}
                        textAnchor="middle"
                        fill={palette.text}
                        fontSize={12}
                        fontWeight={700}
                        fontFamily="Plus Jakarta Sans, sans-serif"
                      >
                        {node.label.length > 22 ? `${node.label.slice(0, 20)}…` : node.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            ) : (
              <div className="h-[400px] flex flex-col items-center justify-center text-center">
                <p className="text-sm font-semibold text-slate-700">
                  Nenhum mapa mental gerado ainda
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Clique em “Gerar Mapa com IA” para visualizar as conexões coloridas entre seus conceitos.
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-4">
          <section className="card-3d p-5 rounded-2xl space-y-2 bg-gradient-to-br from-white via-teal-50/40 to-white">
            <p
              className={`text-xs font-bold ${
                selectedNode
                  ? NODE_STYLE_BY_CATEGORY[selectedNode.category]?.badgeClass ?? 'text-teal-700'
                  : 'text-slate-500'
              }`}
            >
              {selectedNode
                ? `Nível ${selectedNode.depth} · ${
                    NODE_STYLE_BY_CATEGORY[selectedNode.category]?.badgeLabel ?? selectedNode.category
                  }`
                : 'Detalhe do nó'}
            </p>
            <h2 className="font-display text-lg font-bold text-slate-900">
              {selectedNode?.label ?? 'Selecione um conceito'}
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              {selectedNode?.summary ?? 'Clique em qualquer bloco no diagrama para ler a síntese.'}
            </p>
          </section>

          <form
            onSubmit={handleAddChildNode}
            className="card-3d p-5 rounded-2xl space-y-3"
          >
            <h3 className="text-sm font-bold text-slate-900">
              Expandir nó selecionado
            </h3>
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Novo subconceito"
              maxLength={80}
              required
              className="well-3d w-full px-3 py-2 text-xs rounded-xl"
            />
            <textarea
              value={newSummary}
              onChange={(e) => setNewSummary(e.target.value)}
              placeholder="Resumo breve ou exemplo"
              rows={2}
              maxLength={320}
              className="well-3d w-full px-3 py-2 text-xs rounded-xl"
            />
            <button
              type="submit"
              className="btn-3d-primary w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Conectar subconceito
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
