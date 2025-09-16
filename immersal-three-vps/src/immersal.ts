export type Mat4Array = number[]; // 16 numbers, column-major 4x4

export interface LocalizationPose {
  // 4x4 transform from map/world to camera/device (or vice versa depending on SDK)
  // We'll treat this as worldFromCamera by default; consumers can adjust as needed
  worldFromCamera: Mat4Array;
  accuracyMeters?: number;
  timestamp?: number;
}

export interface ContentTransform {
  position: { x: number; y: number; z: number };
  rotationEulerDeg: { x: number; y: number; z: number };
  scale: { x: number; y: number; z: number };
}

export interface ContentItem {
  id: string;
  mapId: number;
  name: string;
  transform: ContentTransform;
  createdAt?: string;
  updatedAt?: string;
}

export interface ImmersalClientOptions {
  token: string;
  mapId: number;
  baseUrl?: string; // Optional override for Content API
}

type PoseCallback = (pose: LocalizationPose) => void;

/**
 * Thin wrapper around Immersal VPS for Web and Content API.
 * Falls back to localStorage stubs if the SDK/API is not reachable.
 */
export class ImmersalClient {
  private readonly token: string;
  private readonly mapId: number;
  private readonly baseUrl: string;
  private poseInterval: number | null = null;

  constructor(options: ImmersalClientOptions) {
    this.token = options.token;
    this.mapId = options.mapId;
    this.baseUrl = options.baseUrl ?? ""; // If provided, e.g., "https://api.immersal.com"
  }

  /**
   * Start localization. Uses window.ImmersalWeb if available; otherwise emits identity pose periodically.
   */
  async startLocalization(videoEl: HTMLVideoElement, onPose: PoseCallback): Promise<void> {
    const anyWindow = window as any;
    if (anyWindow && anyWindow.ImmersalWeb && typeof anyWindow.ImmersalWeb.start === "function") {
      // Hypothetical SDK usage; adjust when integrating official SDK
      await anyWindow.ImmersalWeb.start({
        token: this.token,
        mapId: this.mapId,
        video: videoEl,
        onPose: (m4: number[], meta: any) => {
          onPose({ worldFromCamera: m4, accuracyMeters: meta?.accuracy, timestamp: Date.now() });
        },
      });
      return;
    }

    // Fallback: emit an identity pose every second so app remains operable without SDK
    this.stopLocalization();
    this.poseInterval = window.setInterval(() => {
      onPose({
        worldFromCamera: [
          1, 0, 0, 0,
          0, 1, 0, 0,
          0, 0, 1, 0,
          0, 0, 0, 1,
        ],
        accuracyMeters: 0,
        timestamp: Date.now(),
      });
    }, 1000);
  }

  stopLocalization() {
    const anyWindow = window as any;
    if (anyWindow && anyWindow.ImmersalWeb && typeof anyWindow.ImmersalWeb.stop === "function") {
      anyWindow.ImmersalWeb.stop();
    }
    if (this.poseInterval !== null) {
      window.clearInterval(this.poseInterval);
      this.poseInterval = null;
    }
  }

  // Content API --------------------------------------------------------------

  private get storageKey(): string {
    return `immersal-content-${this.mapId}`;
  }

  async listContent(): Promise<ContentItem[]> {
    if (this.baseUrl) {
      try {
        const res = await fetch(`${this.baseUrl}/content/list`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: this.token, mapId: this.mapId }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        return data?.items ?? [];
      } catch (err) {
        console.warn("Content API list failed; falling back to localStorage", err);
      }
    }
    return this.readLocalContent();
  }

  async createContent(item: Omit<ContentItem, "id" | "createdAt" | "updatedAt">): Promise<ContentItem> {
    if (this.baseUrl) {
      try {
        const res = await fetch(`${this.baseUrl}/content/create`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: this.token, ...item }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        return data?.item as ContentItem;
      } catch (err) {
        console.warn("Content API create failed; saving locally", err);
      }
    }
    const localItem: ContentItem = {
      id: crypto.randomUUID(),
      mapId: item.mapId,
      name: item.name,
      transform: item.transform,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const items = this.readLocalContent();
    items.push(localItem);
    this.writeLocalContent(items);
    return localItem;
  }

  async updateContent(item: ContentItem): Promise<ContentItem> {
    if (this.baseUrl) {
      try {
        const res = await fetch(`${this.baseUrl}/content/update`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: this.token, ...item }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        return data?.item as ContentItem;
      } catch (err) {
        console.warn("Content API update failed; updating locally", err);
      }
    }
    const items = this.readLocalContent();
    const idx = items.findIndex((i) => i.id === item.id);
    if (idx >= 0) {
      items[idx] = { ...item, updatedAt: new Date().toISOString() };
      this.writeLocalContent(items);
    }
    return item;
  }

  async deleteContent(id: string): Promise<void> {
    if (this.baseUrl) {
      try {
        const res = await fetch(`${this.baseUrl}/content/delete`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: this.token, id }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return;
      } catch (err) {
        console.warn("Content API delete failed; deleting locally", err);
      }
    }
    const items = this.readLocalContent().filter((i) => i.id !== id);
    this.writeLocalContent(items);
  }

  // Local storage fallback ---------------------------------------------------

  private readLocalContent(): ContentItem[] {
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed;
    } catch {
      return [];
    }
  }

  private writeLocalContent(items: ContentItem[]) {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(items));
    } catch {}
  }
}

