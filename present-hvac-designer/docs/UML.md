# Schémas UML — PRESENT HVAC DESIGNER

## 1. Diagramme de classes — modèle de données (Prisma)

```mermaid
classDiagram
    class Organization {
      +id: string
      +name: string
      +plan: OrgPlan
    }
    class User {
      +id: string
      +email: string
      +role: UserRole
    }
    class BrandKit {
      +logoUrl: string
      +colorPrimary: string
      +colorSecondary: string
      +colorAccent: string
      +fontHeading: string
      +fontBody: string
    }
    class Project {
      +id: string
      +name: string
      +type: ProjectType
    }
    class Presentation {
      +id: string
      +title: string
      +templateKey: string
      +theme: Json
    }
    class Slide {
      +id: string
      +order: int
      +layoutKey: string
      +background: Json
      +notes: string
    }
    class SlideElement {
      +id: string
      +type: ElementType
      +x: float
      +y: float
      +width: float
      +height: float
      +rotation: float
      +zIndex: int
      +props: Json
    }
    class LibraryItem {
      +key: string
      +category: LibraryCategory
      +label: string
      +svgUrl: string
      +pngUrl: string
      +isoUrl: string
      +view3dUrl: string
    }
    class Template {
      +key: string
      +name: string
      +category: TemplateCategory
      +slidesSpec: Json
    }
    class AssistantRun {
      +kind: AssistantKind
      +input: Json
      +output: Json
    }
    class Export {
      +format: ExportFormat
      +status: ExportStatus
      +fileUrl: string
    }

    Organization "1" --> "1" BrandKit
    Organization "1" --> "*" User
    Organization "1" --> "*" Project
    Organization "1" --> "*" LibraryItem : items custom
    Project "1" --> "*" Presentation
    User "1" --> "*" Presentation : owner
    Presentation "1" --> "*" Slide
    Presentation "1" --> "*" Export
    Slide "1" --> "*" SlideElement
    SlideElement "*" --> "0..1" LibraryItem
```

## 2. Diagramme de classes — modèle éditeur (TypeScript, `src/lib/types.ts`)

```mermaid
classDiagram
    class PresentationModel {
      +id: string
      +title: string
      +templateKey?: string
      +theme: PresentationTheme
      +slides: SlideModel[]
    }
    class SlideModel {
      +id: string
      +order: int
      +background: SlideBackground
      +elements: SlideElementModel[]
    }
    class BaseElement {
      <<abstract>>
      +id: string
      +x: float
      +y: float
      +width: float
      +height: float
      +rotation: float
      +zIndex: int
    }
    class TextElement
    class ImageElement
    class IconElement
    class ShapeElement
    class TableElement
    class DiagramElement
    class ChartElement

    BaseElement <|-- TextElement
    BaseElement <|-- ImageElement
    BaseElement <|-- IconElement
    BaseElement <|-- ShapeElement
    BaseElement <|-- TableElement
    BaseElement <|-- DiagramElement
    BaseElement <|-- ChartElement
    PresentationModel "1" --> "*" SlideModel
    SlideModel "1" --> "*" BaseElement
```

## 3. Séquence — Réécriture IA d'un texte technique

```mermaid
sequenceDiagram
    actor Ingénieur
    participant UI as AIPanel (RewriteTab)
    participant API as /api/ai/rewrite
    participant Claude as Anthropic API

    Ingénieur->>UI: colle un paragraphe CCTP + clique "Générer"
    UI->>API: POST { text }
    API->>Claude: messages.create(system=REWRITE_PROMPT, user=text)
    Claude-->>API: JSON { courte, soutenance, commerciale, impact }
    API-->>UI: 200 { courte, soutenance, commerciale, impact }
    UI-->>Ingénieur: affiche les 4 versions, bouton "Insérer" par version
    Ingénieur->>UI: clique "Insérer" (ex: version impact)
    UI->>UI: store.addElement(slideId, TextElement)
```

## 4. Séquence — Génération d'un synoptique à partir d'un prompt

```mermaid
sequenceDiagram
    actor Ingénieur
    participant UI as AIPanel (SynopticTab)
    participant API as /api/ai/synoptic
    participant Claude as Anthropic API
    participant Layout as layout-synoptic.ts

    Ingénieur->>UI: "2 CTA double flux, 3 PAC réversibles, ballon ECS 2000L"
    UI->>API: POST { description }
    API->>Claude: system=SYNOPTIC_PROMPT
    Claude-->>API: { variant, nodes[], edges[] } (sans coordonnées)
    API->>Layout: layoutSynopticNodes(nodes, edges, w, h)
    Layout-->>API: nodes positionnés (layering topologique)
    API-->>UI: DiagramProps { variant, nodes, edges }
    UI->>UI: store.addElement(slideId, DiagramElement)
```

## 5. Séquence — Export PPTX

```mermaid
sequenceDiagram
    actor Ingénieur
    participant Toolbar
    participant API as /api/export/pptx
    participant Gen as pptxgenjs

    Ingénieur->>Toolbar: clique "Exporter PPTX"
    Toolbar->>API: POST PresentationModel (JSON complet)
    API->>Gen: pour chaque slide → pour chaque élément → addText/addShape/addImage/addTable
    Gen-->>API: Buffer .pptx
    API-->>Toolbar: 200 (application/vnd...presentationml.presentation)
    Toolbar-->>Ingénieur: téléchargement du fichier .pptx
```

## 6. Diagramme de composants (frontend)

```mermaid
graph TD
    EditorPage["/editor/[id]/page.tsx"] --> Toolbar
    EditorPage --> LibrarySidebar
    EditorPage --> Canvas
    EditorPage --> SlidesPanel
    EditorPage --> PropertiesPanel
    EditorPage --> AIPanel

    Canvas --> SlideElementView
    Canvas --> AlignmentGuides
    Canvas -. snapping .-> Snapping["lib/canvas/snapping.ts"]

    LibrarySidebar -. catalogue .-> Catalog["lib/hvac-library/catalog.ts"]
    SlideElementView -. icônes .-> Icons["lib/hvac-library/icons.tsx"]

    AIPanel --> RewriteTab
    AIPanel --> SlidesTab
    AIPanel --> SynopticTab
    AIPanel --> AssistantsTab

    RewriteTab -. fetch .-> RewriteAPI["/api/ai/rewrite"]
    SlidesTab -. fetch .-> SlidesAPI["/api/ai/generate-slides"]
    SynopticTab -. fetch .-> SynopticAPI["/api/ai/synoptic"]
    AssistantsTab -. fetch .-> AssistantsAPI["/api/assistants"]

    Toolbar -. fetch .-> ExportAPI["/api/export/pptx"]
    Toolbar -. client-side .-> Snapshot["lib/export/snapshot.ts (PDF/PNG)"]

    EditorPage --> Store["Zustand: editor-store.ts"]
    Store -. localStorage .-> Browser[(Navigateur)]
```
