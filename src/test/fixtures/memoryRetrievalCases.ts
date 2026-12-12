import type { MemoryCard } from "../../services/memory";

export interface MemoryRetrievalCase {
  id: string;
  query: string;
  selection?: string;
  context: {
    fileHash?: string;
    standardRefs?: string[];
    currentSessionId?: string;
  };
  candidates: MemoryCard[];
  expected: {
    recalledSessionIds: string[];
    rejectedSessionIds: string[];
  };
  reason: string;
  tags: (
    | "synonym"
    | "longSelection"
    | "crossDocument"
    | "crossStandard"
    | "crossEdition"
    | "unrelated"
  )[];
}

function card(id: string, patch: Partial<MemoryCard> = {}): MemoryCard {
  return {
    id,
    sessionId: id,
    title: "历史解读",
    takeaway: "既往理解不参与当前事实判定。",
    topics: [],
    standardRefs: [],
    queries: [],
    documents: [{ fileHash: "doc-card", fileName: `${id}.pdf` }],
    createdAt: 1,
    updatedAt: 1,
    userEdited: false,
    refreshPending: false,
    ...patch,
  };
}

function sameDocument(id: string, topic: string): MemoryCard {
  return card(id, {
    topics: [topic],
    documents: [{ fileHash: "doc-shared", fileName: "shared.pdf" }],
  });
}

function unrelatedSameDocument(id: string): MemoryCard {
  return card(id, {
    title: "正常温升测试",
    topics: ["温升", "热电偶"],
    documents: [{ fileHash: "doc-shared", fileName: "shared.pdf" }],
  });
}

export const MEMORY_RETRIEVAL_CASES: MemoryRetrievalCase[] = [
  {
    id: "P01",
    query: "热电偶和测量部位应当怎样理解",
    context: { fileHash: "doc-current" },
    candidates: [card("p1", { topics: ["热电偶", "测量部位"] })],
    expected: { recalledSessionIds: ["p1"], rejectedSessionIds: [] },
    reason: "跨文档标准未知时，两个精确专业主题提供 0.45 分。",
    tags: ["crossDocument"],
  },
  {
    id: "P02",
    query: "线圈温度和绕组温升应当怎样理解",
    context: { fileHash: "doc-current" },
    candidates: [card("p2", { topics: ["线圈", "温升"] })],
    expected: { recalledSessionIds: ["p2"], rejectedSessionIds: [] },
    reason: "核心温升/线圈温度示例：受控别名与两个专业主题命中。",
    tags: ["synonym", "crossDocument"],
  },
  {
    id: "P03",
    query: "绝缘电阻和泄漏电流应当怎样理解",
    context: { fileHash: "doc-current" },
    candidates: [card("p3", { topics: ["绝缘电阻", "泄漏电流"] })],
    expected: { recalledSessionIds: ["p3"], rejectedSessionIds: [] },
    reason: "跨文档两个专业主题命中。",
    tags: ["crossDocument"],
  },
  {
    id: "P04",
    query: "爬电距离和电气间隙应当怎样理解",
    context: { fileHash: "doc-current" },
    candidates: [card("p4", { topics: ["爬电距离", "电气间隙"] })],
    expected: { recalledSessionIds: ["p4"], rejectedSessionIds: [] },
    reason: "跨文档两个专业主题命中。",
    tags: ["crossDocument"],
  },
  {
    id: "P05",
    query: "接地连续性和保护接地应当怎样理解",
    context: { fileHash: "doc-current" },
    candidates: [card("p5", { topics: ["接地连续性", "保护接地"] })],
    expected: { recalledSessionIds: ["p5"], rejectedSessionIds: [] },
    reason: "跨文档两个专业主题命中。",
    tags: ["crossDocument"],
  },
  {
    id: "P06",
    query: "介电强度和绝缘系统应当怎样理解",
    context: { fileHash: "doc-current" },
    candidates: [card("p6", { topics: ["介电强度", "绝缘系统"] })],
    expected: { recalledSessionIds: ["p6"], rejectedSessionIds: [] },
    reason: "跨文档两个专业主题命中。",
    tags: ["crossDocument"],
  },
  {
    id: "P07",
    query: "异常工作和过载保护应当怎样理解",
    context: { fileHash: "doc-current" },
    candidates: [card("p7", { topics: ["异常工作", "过载保护"] })],
    expected: { recalledSessionIds: ["p7"], rejectedSessionIds: [] },
    reason: "跨文档两个专业主题命中。",
    tags: ["crossDocument"],
  },
  {
    id: "P08",
    query: "机械强度和冲击测试应当怎样理解",
    context: { fileHash: "doc-current" },
    candidates: [card("p8", { topics: ["机械强度", "冲击测试"] })],
    expected: { recalledSessionIds: ["p8"], rejectedSessionIds: [] },
    reason: "跨文档两个专业主题命中。",
    tags: ["crossDocument"],
  },
  {
    id: "P09",
    query: "防护等级和外壳应当怎样理解",
    context: { fileHash: "doc-current" },
    candidates: [card("p9", { topics: ["防护等级", "外壳"] })],
    expected: { recalledSessionIds: ["p9"], rejectedSessionIds: [] },
    reason: "跨文档两个专业主题命中。",
    tags: ["crossDocument"],
  },
  {
    id: "P10",
    query: "输入功率和额定电压应当怎样理解",
    context: { fileHash: "doc-current" },
    candidates: [card("p10", { topics: ["输入功率", "额定电压"] })],
    expected: { recalledSessionIds: ["p10"], rejectedSessionIds: [] },
    reason: "跨文档两个专业主题命中。",
    tags: ["crossDocument"],
  },

  {
    id: "P11",
    query: "热电偶的现场安装位置和固定方式需要结合具体条件",
    context: { fileHash: "doc-shared" },
    candidates: [sameDocument("p11", "热电偶")],
    expected: { recalledSessionIds: ["p11"], rejectedSessionIds: [] },
    reason: "同一文档允许一个有效主题与文档分共同达到召回阈值。",
    tags: [],
  },
  {
    id: "P12",
    query: "绕组的现场安装位置和固定方式需要结合具体条件",
    context: { fileHash: "doc-shared" },
    candidates: [sameDocument("p12", "绕组")],
    expected: { recalledSessionIds: ["p12"], rejectedSessionIds: [] },
    reason: "同一文档允许一个有效主题与文档分共同达到召回阈值。",
    tags: [],
  },
  {
    id: "P13",
    query: "绝缘电阻的现场安装位置和固定方式需要结合具体条件",
    context: { fileHash: "doc-shared" },
    candidates: [sameDocument("p13", "绝缘电阻")],
    expected: { recalledSessionIds: ["p13"], rejectedSessionIds: [] },
    reason: "同一文档允许一个有效主题与文档分共同达到召回阈值。",
    tags: [],
  },
  {
    id: "P14",
    query: "爬电距离的现场安装位置和固定方式需要结合具体条件",
    context: { fileHash: "doc-shared" },
    candidates: [sameDocument("p14", "爬电距离")],
    expected: { recalledSessionIds: ["p14"], rejectedSessionIds: [] },
    reason: "同一文档允许一个有效主题与文档分共同达到召回阈值。",
    tags: [],
  },
  {
    id: "P15",
    query: "接地连续性的现场安装位置和固定方式需要结合具体条件",
    context: { fileHash: "doc-shared" },
    candidates: [sameDocument("p15", "接地连续性")],
    expected: { recalledSessionIds: ["p15"], rejectedSessionIds: [] },
    reason: "同一文档允许一个有效主题与文档分共同达到召回阈值。",
    tags: [],
  },
  {
    id: "P16",
    query: "介电强度的现场安装位置和固定方式需要结合具体条件",
    context: { fileHash: "doc-shared" },
    candidates: [sameDocument("p16", "介电强度")],
    expected: { recalledSessionIds: ["p16"], rejectedSessionIds: [] },
    reason: "同一文档允许一个有效主题与文档分共同达到召回阈值。",
    tags: [],
  },
  {
    id: "P17",
    query: "异常工作的现场安装位置和固定方式需要结合具体条件",
    context: { fileHash: "doc-shared" },
    candidates: [sameDocument("p17", "异常工作")],
    expected: { recalledSessionIds: ["p17"], rejectedSessionIds: [] },
    reason: "同一文档允许一个有效主题与文档分共同达到召回阈值。",
    tags: [],
  },
  {
    id: "P18",
    query: "机械强度的现场安装位置和固定方式需要结合具体条件",
    context: { fileHash: "doc-shared" },
    candidates: [sameDocument("p18", "机械强度")],
    expected: { recalledSessionIds: ["p18"], rejectedSessionIds: [] },
    reason: "同一文档允许一个有效主题与文档分共同达到召回阈值。",
    tags: [],
  },
  {
    id: "P19",
    query: "防护等级的现场安装位置和固定方式需要结合具体条件",
    context: { fileHash: "doc-shared" },
    candidates: [sameDocument("p19", "防护等级")],
    expected: { recalledSessionIds: ["p19"], rejectedSessionIds: [] },
    reason: "同一文档允许一个有效主题与文档分共同达到召回阈值。",
    tags: [],
  },
  {
    id: "P20",
    query: "输入功率的现场安装位置和固定方式需要结合具体条件",
    context: { fileHash: "doc-shared" },
    candidates: [sameDocument("p20", "输入功率")],
    expected: { recalledSessionIds: ["p20"], rejectedSessionIds: [] },
    reason: "同一文档允许一个有效主题与文档分共同达到召回阈值。",
    tags: [],
  },

  {
    id: "P21",
    query: "IEC 60335-1:2020 Clause 8.1 的具体内容",
    context: { fileHash: "doc-current" },
    candidates: [
      card("p21", {
        standardRefs: ["IEC 60335-1:2020"],
        topics: ["Clause 8.1"],
      }),
    ],
    expected: { recalledSessionIds: ["p21"], rejectedSessionIds: [] },
    reason: "相同标准与显式版本下，结构编号独立贡献 0.25 分。",
    tags: ["crossDocument"],
  },
  {
    id: "P22",
    query: "IEC 60335-1:2020 Clause 9.2 的具体内容",
    context: { fileHash: "doc-current" },
    candidates: [
      card("p22", {
        standardRefs: ["IEC 60335-1:2020"],
        topics: ["Clause 9.2"],
      }),
    ],
    expected: { recalledSessionIds: ["p22"], rejectedSessionIds: [] },
    reason: "相同标准与显式版本下，结构编号独立贡献 0.25 分。",
    tags: ["crossDocument"],
  },
  {
    id: "P23",
    query: "IEC 60335-1:2020 Clause 11.3 的具体内容",
    context: { fileHash: "doc-current" },
    candidates: [
      card("p23", {
        standardRefs: ["IEC 60335-1:2020"],
        topics: ["Clause 11.3"],
      }),
    ],
    expected: { recalledSessionIds: ["p23"], rejectedSessionIds: [] },
    reason: "相同标准与显式版本下，结构编号独立贡献 0.25 分。",
    tags: ["crossDocument"],
  },
  {
    id: "P24",
    query: "IEC 60335-1:2020 Annex A 的具体内容",
    context: { fileHash: "doc-current" },
    candidates: [
      card("p24", { standardRefs: ["IEC 60335-1:2020"], topics: ["Annex A"] }),
    ],
    expected: { recalledSessionIds: ["p24"], rejectedSessionIds: [] },
    reason: "相同标准与显式版本下，结构编号独立贡献 0.25 分。",
    tags: ["crossDocument"],
  },
  {
    id: "P25",
    query: "IEC 60335-1:2020 Table 2 的具体内容",
    context: { fileHash: "doc-current" },
    candidates: [
      card("p25", { standardRefs: ["IEC 60335-1:2020"], topics: ["Table 2"] }),
    ],
    expected: { recalledSessionIds: ["p25"], rejectedSessionIds: [] },
    reason: "相同标准与显式版本下，结构编号独立贡献 0.25 分。",
    tags: ["crossDocument"],
  },
  {
    id: "P26",
    query: "IEC 60335-1:2020 Figure 3 的具体内容",
    context: { fileHash: "doc-current" },
    candidates: [
      card("p26", { standardRefs: ["IEC 60335-1:2020"], topics: ["Figure 3"] }),
    ],
    expected: { recalledSessionIds: ["p26"], rejectedSessionIds: [] },
    reason: "相同标准与显式版本下，结构编号独立贡献 0.25 分。",
    tags: ["crossDocument"],
  },
  {
    id: "P27",
    query: "IEC 60335-1:2020 Clause 5.1.2 的具体内容",
    context: { fileHash: "doc-current" },
    candidates: [
      card("p27", {
        standardRefs: ["IEC 60335-1:2020"],
        topics: ["Clause 5.1.2"],
      }),
    ],
    expected: { recalledSessionIds: ["p27"], rejectedSessionIds: [] },
    reason: "相同标准与显式版本下，结构编号独立贡献 0.25 分。",
    tags: ["crossDocument"],
  },
  {
    id: "P28",
    query: "IEC 60335-1:2020 Annex B 的具体内容",
    context: { fileHash: "doc-current" },
    candidates: [
      card("p28", { standardRefs: ["IEC 60335-1:2020"], topics: ["Annex B"] }),
    ],
    expected: { recalledSessionIds: ["p28"], rejectedSessionIds: [] },
    reason: "相同标准与显式版本下，结构编号独立贡献 0.25 分。",
    tags: ["crossDocument"],
  },
  {
    id: "P29",
    query: "IEC 60335-1:2020 Table 4 的具体内容",
    context: { fileHash: "doc-current" },
    candidates: [
      card("p29", { standardRefs: ["IEC 60335-1:2020"], topics: ["Table 4"] }),
    ],
    expected: { recalledSessionIds: ["p29"], rejectedSessionIds: [] },
    reason: "相同标准与显式版本下，结构编号独立贡献 0.25 分。",
    tags: ["crossDocument"],
  },
  {
    id: "P30",
    query: "IEC 60335-1:2020 Clause 22.1 的具体内容",
    context: { fileHash: "doc-current" },
    candidates: [
      card("p30", {
        standardRefs: ["IEC 60335-1:2020"],
        topics: ["Clause 22.1"],
      }),
    ],
    expected: { recalledSessionIds: ["p30"], rejectedSessionIds: [] },
    reason: "相同标准与显式版本下，结构编号独立贡献 0.25 分。",
    tags: ["crossDocument"],
  },

  {
    id: "P31",
    query: "IEC 60335-1:2020 中热电偶与测量部位",
    context: { fileHash: "doc-current" },
    candidates: [
      card("p31", {
        standardRefs: ["IEC 60335-1"],
        topics: ["热电偶", "测量部位"],
      }),
    ],
    expected: { recalledSessionIds: ["p31"], rejectedSessionIds: [] },
    reason: "同族标准一方版本未知时保留候选，文本主题仍独立计分。",
    tags: ["crossDocument", "crossEdition"],
  },
  {
    id: "P32",
    query: "IEC 60335-1:2020 中绕组与温升",
    context: { fileHash: "doc-current" },
    candidates: [
      card("p32", { standardRefs: ["IEC 60335-1"], topics: ["绕组", "温升"] }),
    ],
    expected: { recalledSessionIds: ["p32"], rejectedSessionIds: [] },
    reason: "同族标准一方版本未知时保留候选，文本主题仍独立计分。",
    tags: ["crossDocument", "crossEdition"],
  },
  {
    id: "P33",
    query: "IEC 60335-1:2020 中绝缘电阻与泄漏电流",
    context: { fileHash: "doc-current" },
    candidates: [
      card("p33", {
        standardRefs: ["IEC 60335-1"],
        topics: ["绝缘电阻", "泄漏电流"],
      }),
    ],
    expected: { recalledSessionIds: ["p33"], rejectedSessionIds: [] },
    reason: "同族标准一方版本未知时保留候选，文本主题仍独立计分。",
    tags: ["crossDocument", "crossEdition"],
  },
  {
    id: "P34",
    query: "IEC 60335-1:2020 中爬电距离与电气间隙",
    context: { fileHash: "doc-current" },
    candidates: [
      card("p34", {
        standardRefs: ["IEC 60335-1"],
        topics: ["爬电距离", "电气间隙"],
      }),
    ],
    expected: { recalledSessionIds: ["p34"], rejectedSessionIds: [] },
    reason: "同族标准一方版本未知时保留候选，文本主题仍独立计分。",
    tags: ["crossDocument", "crossEdition"],
  },
  {
    id: "P35",
    query: "IEC 60335-1:2020 中接地连续性与保护接地",
    context: { fileHash: "doc-current" },
    candidates: [
      card("p35", {
        standardRefs: ["IEC 60335-1"],
        topics: ["接地连续性", "保护接地"],
      }),
    ],
    expected: { recalledSessionIds: ["p35"], rejectedSessionIds: [] },
    reason: "同族标准一方版本未知时保留候选，文本主题仍独立计分。",
    tags: ["crossDocument", "crossEdition"],
  },

  {
    id: "P36",
    query: "稳定判定的具体含义",
    selection: "完全无关的选区内容".repeat(60),
    context: { fileHash: "doc-current" },
    candidates: [card("p36", { queries: ["稳定判定的具体含义"] })],
    expected: { recalledSessionIds: ["p36"], rejectedSessionIds: [] },
    reason: "历史问题完全命中时 questionCoverage 为 1，长选区不稀释问题分。",
    tags: ["longSelection", "crossDocument"],
  },
  {
    id: "P37",
    query: "热电偶布置的核心目的",
    selection: "完全无关的选区内容".repeat(60),
    context: { fileHash: "doc-current" },
    candidates: [card("p37", { queries: ["热电偶布置的核心目的"] })],
    expected: { recalledSessionIds: ["p37"], rejectedSessionIds: [] },
    reason: "历史问题完全命中时 questionCoverage 为 1，长选区不稀释问题分。",
    tags: ["longSelection", "crossDocument"],
  },
  {
    id: "P38",
    query: "绕组温升和表面温度的区别",
    selection: "完全无关的选区内容".repeat(60),
    context: { fileHash: "doc-current" },
    candidates: [card("p38", { queries: ["绕组温升和表面温度的区别"] })],
    expected: { recalledSessionIds: ["p38"], rejectedSessionIds: [] },
    reason: "历史问题完全命中时 questionCoverage 为 1，长选区不稀释问题分。",
    tags: ["longSelection", "crossDocument"],
  },
  {
    id: "P39",
    query: "异常工作条件的判断方法",
    selection: "完全无关的选区内容".repeat(60),
    context: { fileHash: "doc-current" },
    candidates: [card("p39", { queries: ["异常工作条件的判断方法"] })],
    expected: { recalledSessionIds: ["p39"], rejectedSessionIds: [] },
    reason: "历史问题完全命中时 questionCoverage 为 1，长选区不稀释问题分。",
    tags: ["longSelection", "crossDocument"],
  },
  {
    id: "P40",
    query: "保护接地连续性的检查思路",
    selection: "完全无关的选区内容".repeat(60),
    context: { fileHash: "doc-current" },
    candidates: [card("p40", { queries: ["保护接地连续性的检查思路"] })],
    expected: { recalledSessionIds: ["p40"], rejectedSessionIds: [] },
    reason: "历史问题完全命中时 questionCoverage 为 1，长选区不稀释问题分。",
    tags: ["longSelection", "crossDocument"],
  },

  {
    id: "N01",
    query: "IEC 60335-1:2020 Clause 8.1 的要求",
    context: { fileHash: "doc-current" },
    candidates: [
      card("n1", { standardRefs: ["UL 1598"], topics: ["Clause 8.1"] }),
    ],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n1"] },
    reason: "不同标准身份直接排除。",
    tags: ["crossStandard", "crossDocument"],
  },
  {
    id: "N02",
    query: "IEC 60335-1:2020 Clause 8.1 的要求",
    context: { fileHash: "doc-current" },
    candidates: [
      card("n2", { standardRefs: ["GB/T 4706.1"], topics: ["Clause 8.1"] }),
    ],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n2"] },
    reason: "不同标准身份直接排除。",
    tags: ["crossStandard", "crossDocument"],
  },
  {
    id: "N03",
    query: "IEC 60335-1:2020 Clause 8.1 的要求",
    context: { fileHash: "doc-current" },
    candidates: [
      card("n3", {
        standardRefs: ["EN IEC 60335-1:2020"],
        topics: ["Clause 8.1"],
      }),
    ],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n3"] },
    reason: "EN IEC 与 IEC 默认隔离，不推断区域采纳关系。",
    tags: ["crossStandard", "crossDocument"],
  },
  {
    id: "N04",
    query: "IEC 60335-1:2020 Clause 8.1 的要求",
    context: { fileHash: "doc-current" },
    candidates: [
      card("n4", { standardRefs: ["ASTM F963"], topics: ["Clause 8.1"] }),
    ],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n4"] },
    reason: "不同标准身份直接排除。",
    tags: ["crossStandard", "crossDocument"],
  },
  {
    id: "N05",
    query: "IEC 60335-1:2020 Clause 8.1 的要求",
    context: { fileHash: "doc-current" },
    candidates: [
      card("n5", { standardRefs: ["IEEE 802.3"], topics: ["Clause 8.1"] }),
    ],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n5"] },
    reason: "不同标准身份直接排除。",
    tags: ["crossStandard", "crossDocument"],
  },
  {
    id: "N06",
    query: "IEC 60335-1:2020 Clause 8.1 的要求",
    context: { fileHash: "doc-current" },
    candidates: [
      card("n6", { standardRefs: ["ISO 13849-1"], topics: ["Clause 8.1"] }),
    ],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n6"] },
    reason: "不同标准身份直接排除。",
    tags: ["crossStandard", "crossDocument"],
  },
  {
    id: "N07",
    query: "IEC 60335-1:2020 Clause 8.1 的要求",
    context: { fileHash: "doc-current" },
    candidates: [
      card("n7", { standardRefs: ["UL 60335-1"], topics: ["Clause 8.1"] }),
    ],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n7"] },
    reason: "不同出版方前缀直接排除。",
    tags: ["crossStandard", "crossDocument"],
  },
  {
    id: "N08",
    query: "IEC 60335-1:2020 Clause 8.1 的要求",
    context: { fileHash: "doc-current" },
    candidates: [
      card("n8", { standardRefs: ["GB 4943.1"], topics: ["Clause 8.1"] }),
    ],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n8"] },
    reason: "不同标准身份直接排除。",
    tags: ["crossStandard", "crossDocument"],
  },
  {
    id: "N09",
    query: "IEC 60335-1:2020 Clause 8.1 的要求",
    context: { fileHash: "doc-current" },
    candidates: [
      card("n9", {
        standardRefs: ["IEC 60335-2-15:2020"],
        topics: ["Clause 8.1"],
      }),
    ],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n9"] },
    reason: "完整部分号不同即不同 familyKey。",
    tags: ["crossStandard", "crossDocument"],
  },
  {
    id: "N10",
    query: "IEC 60335-1:2020 Clause 8.1 的要求",
    context: { fileHash: "doc-current" },
    candidates: [
      card("n10", {
        standardRefs: ["EN 60335-1:2020"],
        topics: ["Clause 8.1"],
      }),
    ],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n10"] },
    reason: "EN 与 IEC 默认隔离。",
    tags: ["crossStandard", "crossDocument"],
  },

  {
    id: "N11",
    query: "IEC 60335-1:2020 Clause 8.1 的要求",
    context: { fileHash: "doc-current" },
    candidates: [
      card("n11", {
        standardRefs: ["IEC 60335-1:2010"],
        topics: ["Clause 8.1"],
      }),
    ],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n11"] },
    reason: "显式版本不同且没有其他兼容标准对，直接排除。",
    tags: ["crossEdition", "crossDocument"],
  },
  {
    id: "N12",
    query: "IEC 60335-1:2020 Clause 8.1 的要求",
    context: { fileHash: "doc-current" },
    candidates: [
      card("n12", {
        standardRefs: ["IEC 60335-1:2012"],
        topics: ["Clause 8.1"],
      }),
    ],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n12"] },
    reason: "显式版本不同且没有其他兼容标准对，直接排除。",
    tags: ["crossEdition", "crossDocument"],
  },
  {
    id: "N13",
    query: "IEC 60335-1:2020 Clause 8.1 的要求",
    context: { fileHash: "doc-current" },
    candidates: [
      card("n13", {
        standardRefs: ["IEC 60335-1:2014"],
        topics: ["Clause 8.1"],
      }),
    ],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n13"] },
    reason: "显式版本不同且没有其他兼容标准对，直接排除。",
    tags: ["crossEdition", "crossDocument"],
  },
  {
    id: "N14",
    query: "IEC 60335-1:2020 Clause 8.1 的要求",
    context: { fileHash: "doc-current" },
    candidates: [
      card("n14", {
        standardRefs: ["IEC 60335-1:2016"],
        topics: ["Clause 8.1"],
      }),
    ],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n14"] },
    reason: "显式版本不同且没有其他兼容标准对，直接排除。",
    tags: ["crossEdition", "crossDocument"],
  },
  {
    id: "N15",
    query: "IEC 60335-1:2020 Clause 8.1 的要求",
    context: { fileHash: "doc-current" },
    candidates: [
      card("n15", {
        standardRefs: ["IEC 60335-1:2018"],
        topics: ["Clause 8.1"],
      }),
    ],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n15"] },
    reason: "显式版本不同且没有其他兼容标准对，直接排除。",
    tags: ["crossEdition", "crossDocument"],
  },
  {
    id: "N16",
    query: "IEC 60335-1:2020 Clause 8.1 的要求",
    context: { fileHash: "doc-current" },
    candidates: [
      card("n16", {
        standardRefs: ["IEC 60335-1:2019"],
        topics: ["Clause 8.1"],
      }),
    ],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n16"] },
    reason: "显式版本不同且没有其他兼容标准对，直接排除。",
    tags: ["crossEdition", "crossDocument"],
  },
  {
    id: "N17",
    query: "IEC 60335-1:2020 Clause 8.1 的要求",
    context: { fileHash: "doc-current" },
    candidates: [
      card("n17", {
        standardRefs: ["IEC 60335-1:2021"],
        topics: ["Clause 8.1"],
      }),
    ],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n17"] },
    reason: "显式版本不同且没有其他兼容标准对，直接排除。",
    tags: ["crossEdition", "crossDocument"],
  },
  {
    id: "N18",
    query: "IEC 60335-1:2020 Clause 8.1 的要求",
    context: { fileHash: "doc-current" },
    candidates: [
      card("n18", {
        standardRefs: ["IEC 60335-1:2022"],
        topics: ["Clause 8.1"],
      }),
    ],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n18"] },
    reason: "显式版本不同且没有其他兼容标准对，直接排除。",
    tags: ["crossEdition", "crossDocument"],
  },
  {
    id: "N19",
    query: "IEC 60335-1:2020 Clause 8.1 的要求",
    context: { fileHash: "doc-current" },
    candidates: [
      card("n19", {
        standardRefs: ["IEC 60335-1:2023"],
        topics: ["Clause 8.1"],
      }),
    ],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n19"] },
    reason: "显式版本不同且没有其他兼容标准对，直接排除。",
    tags: ["crossEdition", "crossDocument"],
  },
  {
    id: "N20",
    query: "IEC 60335-1:2020 Clause 8.1 的要求",
    context: { fileHash: "doc-current" },
    candidates: [
      card("n20", {
        standardRefs: ["IEC 60335-1:2024"],
        topics: ["Clause 8.1"],
      }),
    ],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n20"] },
    reason: "显式版本不同且没有其他兼容标准对，直接排除。",
    tags: ["crossEdition", "crossDocument"],
  },

  {
    id: "N21",
    query: "热电偶的固定方式和安装位置需要结合现场条件综合判断",
    context: { fileHash: "doc-current" },
    candidates: [card("n21", { topics: ["热电偶"] })],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n21"] },
    reason: "标准未知且跨文档时，单个主题不足以达到阈值。",
    tags: ["crossDocument"],
  },
  {
    id: "N22",
    query: "绕组的固定方式和安装位置需要结合现场条件综合判断",
    context: { fileHash: "doc-current" },
    candidates: [card("n22", { topics: ["绕组"] })],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n22"] },
    reason: "标准未知且跨文档时，单个主题不足以达到阈值。",
    tags: ["crossDocument"],
  },
  {
    id: "N23",
    query: "绝缘电阻的固定方式和安装位置需要结合现场条件综合判断",
    context: { fileHash: "doc-current" },
    candidates: [card("n23", { topics: ["绝缘电阻"] })],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n23"] },
    reason: "标准未知且跨文档时，单个主题不足以达到阈值。",
    tags: ["crossDocument"],
  },
  {
    id: "N24",
    query: "爬电距离的固定方式和安装位置需要结合现场条件综合判断",
    context: { fileHash: "doc-current" },
    candidates: [card("n24", { topics: ["爬电距离"] })],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n24"] },
    reason: "标准未知且跨文档时，单个主题不足以达到阈值。",
    tags: ["crossDocument"],
  },
  {
    id: "N25",
    query: "接地连续性的固定方式和安装位置需要结合现场条件综合判断",
    context: { fileHash: "doc-current" },
    candidates: [card("n25", { topics: ["接地连续性"] })],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n25"] },
    reason: "标准未知且跨文档时，单个主题不足以达到阈值。",
    tags: ["crossDocument"],
  },
  {
    id: "N26",
    query: "介电强度的固定方式和安装位置需要结合现场条件综合判断",
    context: { fileHash: "doc-current" },
    candidates: [card("n26", { topics: ["介电强度"] })],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n26"] },
    reason: "标准未知且跨文档时，单个主题不足以达到阈值。",
    tags: ["crossDocument"],
  },
  {
    id: "N27",
    query: "异常工作的固定方式和安装位置需要结合现场条件综合判断",
    context: { fileHash: "doc-current" },
    candidates: [card("n27", { topics: ["异常工作"] })],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n27"] },
    reason: "标准未知且跨文档时，单个主题不足以达到阈值。",
    tags: ["crossDocument"],
  },
  {
    id: "N28",
    query: "机械强度的固定方式和安装位置需要结合现场条件综合判断",
    context: { fileHash: "doc-current" },
    candidates: [card("n28", { topics: ["机械强度"] })],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n28"] },
    reason: "标准未知且跨文档时，单个主题不足以达到阈值。",
    tags: ["crossDocument"],
  },
  {
    id: "N29",
    query: "防护等级的固定方式和安装位置需要结合现场条件综合判断",
    context: { fileHash: "doc-current" },
    candidates: [card("n29", { topics: ["防护等级"] })],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n29"] },
    reason: "标准未知且跨文档时，单个主题不足以达到阈值。",
    tags: ["crossDocument"],
  },
  {
    id: "N30",
    query: "输入功率的固定方式和安装位置需要结合现场条件综合判断",
    context: { fileHash: "doc-current" },
    candidates: [card("n30", { topics: ["输入功率"] })],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n30"] },
    reason: "标准未知且跨文档时，单个主题不足以达到阈值。",
    tags: ["crossDocument"],
  },

  {
    id: "N31",
    query: "标志耐久性和使用说明的字体要求",
    context: { fileHash: "doc-shared" },
    candidates: [unrelatedSameDocument("n31")],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n31"] },
    reason: "同文档但问题和主题完全无关，仅文档分 0.10。",
    tags: ["unrelated"],
  },
  {
    id: "N32",
    query: "铭牌耐擦拭测试的判定",
    context: { fileHash: "doc-shared" },
    candidates: [unrelatedSameDocument("n32")],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n32"] },
    reason: "同文档但问题和主题完全无关，仅文档分 0.10。",
    tags: ["unrelated"],
  },
  {
    id: "N33",
    query: "说明书警告语的表达方式",
    context: { fileHash: "doc-shared" },
    candidates: [unrelatedSameDocument("n33")],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n33"] },
    reason: "同文档但问题和主题完全无关，仅文档分 0.10。",
    tags: ["unrelated"],
  },
  {
    id: "N34",
    query: "产品型号标识的清晰度",
    context: { fileHash: "doc-shared" },
    candidates: [unrelatedSameDocument("n34")],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n34"] },
    reason: "同文档但问题和主题完全无关，仅文档分 0.10。",
    tags: ["unrelated"],
  },
  {
    id: "N35",
    query: "包装标识的持久性",
    context: { fileHash: "doc-shared" },
    candidates: [unrelatedSameDocument("n35")],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n35"] },
    reason: "同文档但问题和主题完全无关，仅文档分 0.10。",
    tags: ["unrelated"],
  },
  {
    id: "N36",
    query: "热电偶和测量部位",
    context: { fileHash: "doc-current" },
    candidates: [
      card("n36", { topics: ["热电偶", "测量部位"], refreshPending: true }),
    ],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n36"] },
    reason: "待重建卡片即使分数足够也不得参与召回。",
    tags: ["crossDocument"],
  },
  {
    id: "N37",
    query: "热电偶和测量部位",
    context: { fileHash: "doc-current", currentSessionId: "n37" },
    candidates: [card("n37", { topics: ["热电偶", "测量部位"] })],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n37"] },
    reason: "当前会话自己的卡片在评分前排除。",
    tags: ["crossDocument"],
  },
  {
    id: "N38",
    query: "IEC 60335-1:2020 标志耐久性要求",
    context: { fileHash: "doc-current" },
    candidates: [
      card("n38", {
        standardRefs: ["IEC 60335-1:2020"],
        topics: ["温升", "热电偶"],
      }),
    ],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n38"] },
    reason: "只有相同标准而没有结构或文本命中时总分仅 0.20。",
    tags: ["unrelated", "crossDocument"],
  },
  {
    id: "N39",
    query: "Clause 8.1",
    context: { fileHash: "doc-current" },
    candidates: [card("n39", { topics: ["Clause 8.1"] })],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n39"] },
    reason: "标准未知的跨文档结构编号不计分，总分为零。",
    tags: ["crossDocument"],
  },
  {
    id: "N40",
    query: "绝缘电阻测试的预处理时间",
    context: { fileHash: "doc-shared" },
    candidates: [unrelatedSameDocument("n40")],
    expected: { recalledSessionIds: [], rejectedSessionIds: ["n40"] },
    reason: "相同文件不是充分条件，无文本或结构命中时仍低于阈值。",
    tags: ["unrelated"],
  },
];
