import { AssetManager, AudioClip, AudioSource, Node, assetManager } from 'cc';
import { legacyAudioService } from '../core/LegacyAudioService';

let webAudio: AudioContext | null = null;
const MAX_CUE_DELAY_MS = 500;
const MAX_ACTIVE_CUES = 6;

function audioContextClass(): typeof AudioContext | undefined {
    if (typeof window === 'undefined') return;
    return window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
}

/** Call on replay entry or the Play click, before requests and prefab loads consume the browser gesture. */
export function primeReplayAudio(): void {
    const Context = audioContextClass();
    if (!Context || globalThis.navigator?.userActivation?.isActive === false) return;
    try {
        webAudio ??= new Context();
        if (webAudio.state !== 'running') void webAudio.resume().catch(() => {});
    } catch {
        // Audio policy/unsupported devices must not prevent viewing the hand.
    }
}

type Effect = { stop: () => void; setVolume: (value: number) => void };

/** Replay plays the imported game cues using the existing game sound settings. This output is isolated from live play. */
export class ReplayAudio {
    private readonly effects = new Set<Effect>();
    private readonly clips = new Map<string, Promise<AudioClip>>();
    private readonly buffers = new Map<string, Promise<AudioBuffer>>();
    private gain: GainNode | null = null;
    private readonly removeSettings: () => void;
    private bundleRequest: Promise<AssetManager.Bundle> | null = null;
    private cancelVersion = 0;
    private disposed = false;
    private volume = 0;

    public constructor(private readonly host: Node, private readonly bundleName: string) {
        this.removeSettings = legacyAudioService.onSettingsChanged(settings => {
            this.volume = settings.effectsEnabled && Number.isFinite(settings.effectsVolume)
                ? Math.max(0, Math.min(1, settings.effectsVolume)) : 0;
            if (!this.volume) this.cancel();
            else for (const effect of this.effects) effect.setVolume(this.volume);
        });
    }

    /** Prefetch the first use without making the replay wait for optional sounds. */
    public prefetch(paths: readonly string[]): void {
        if (this.disposed || !this.volume) return;
        for (const path of new Set(paths)) void this.loadCue(path).catch(() => {});
    }

    public play(paths: readonly string[]): void {
        if (!paths.length || this.disposed || !this.volume || !this.host.isValid) return;
        // In Web Audio a source started in a suspended context would queue and
        // burst on the next tap. Skip those old sounds; only subsequent events may play.
        if (audioContextClass() && webAudio?.state !== 'running') return;
        const version = this.cancelVersion;
        const deadline = performance.now() + MAX_CUE_DELAY_MS;
        for (const path of new Set(paths)) {
            void this.loadCue(path).then(cue => {
                if (this.disposed || !this.host.isValid || !this.volume
                    || this.cancelVersion !== version || performance.now() > deadline) return;
                if (cue instanceof AudioClip) this.playNative(cue);
                else if (webAudio?.state === 'running') this.playWeb(cue, webAudio);
            }).catch(() => {});
        }
    }

    public cancel(): void {
        this.cancelVersion += 1;
        for (const effect of this.effects) effect.stop();
    }

    public destroy(): void {
        this.disposed = true;
        this.cancel();
        this.removeSettings();
        this.gain?.disconnect();
        this.gain = null;
        this.clips.clear();
        this.buffers.clear();
    }

    private loadCue(path: string): Promise<AudioClip | AudioBuffer> {
        // Unsupported/non-web targets use Cocos audio directly. On browsers use
        // Cocos' resolved native clip URL (honors Creator preview, hashes and asset bundles)
        // with a stoppable buffer source: AudioSource.playOneShot() provides no cancellation handle.
        const context = webAudio;
        if (!audioContextClass() || !context) return this.loadClip(path);
        const loaded = this.buffers.get(path);
        if (loaded) return loaded;
        const request = this.loadClip(path).then(async clip => {
            if (this.disposed || !clip.nativeUrl) throw new Error('回放音效不可用');
            const response = await fetch(clip.nativeUrl);
            if (!response.ok) throw new Error('回放音效加载失败');
            const bytes = await response.arrayBuffer();
            return new Promise<AudioBuffer>((resolve, reject) => {
                const decoding = context.decodeAudioData(bytes, resolve, reject);
                // Older WebKit delivers callbacks rather than a promise.
                void decoding?.catch(reject);
            });
        });
        this.buffers.set(path, request);
        void request.catch(() => { if (this.buffers.get(path) === request) this.buffers.delete(path); });
        return request;
    }

    private loadClip(path: string): Promise<AudioClip> {
        const loaded = this.clips.get(path);
        if (loaded) return loaded;
        this.bundleRequest ??= new Promise<AssetManager.Bundle>((resolve, reject) => {
            const bundle = assetManager.getBundle(this.bundleName);
            if (bundle) resolve(bundle);
            else assetManager.loadBundle(this.bundleName, (err, value) =>
                err || !value ? reject(err ?? new Error('回放音效资源包不存在')) : resolve(value));
        });
        const bundleRequest = this.bundleRequest;
        const request = bundleRequest.then(bundle => new Promise<AudioClip>((resolve, reject) => {
            bundle.load(path, AudioClip, (err, value) =>
                err || !value ? reject(err ?? new Error('回放音效不存在')) : resolve(value));
        }), error => {
            if (this.bundleRequest === bundleRequest) this.bundleRequest = null;
            throw error;
        });
        this.clips.set(path, request);
        void request.catch(() => { if (this.clips.get(path) === request) this.clips.delete(path); });
        return request;
    }

    private remember(effect: Effect): void {
        if (this.effects.size >= MAX_ACTIVE_CUES) this.effects.values().next().value?.stop();
        this.effects.add(effect);
        effect.setVolume(this.volume);
    }

    private playWeb(buffer: AudioBuffer, context: AudioContext): void {
        // A replay can be opened without a gesture and enabled on its own Play button later.
        if (!this.gain) {
            this.gain = context.createGain();
            this.gain.connect(context.destination);
        }
        const gain = this.gain;
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(gain);
        const clear = (): void => {
            this.effects.delete(effect);
            source.onended = null;
            source.disconnect();
        };
        const effect: Effect = { stop: () => { clear(); source.stop(); }, setVolume: value => { gain.gain.value = value; } };
        this.remember(effect);
        source.onended = clear;
        try { source.start(); } catch { clear(); }
    }

    private playNative(clip: AudioClip): void {
        const node = new Node('ReplayAudioCue');
        this.host.addChild(node);
        const source = node.addComponent(AudioSource);
        source.playOnAwake = false;
        const clear = (): void => {
            this.effects.delete(effect);
            if (node.isValid) node.destroy();
        };
        const effect: Effect = {
            stop: () => { source.stop(); clear(); },
            setVolume: value => { if (node.isValid) source.volume = value; },
        };
        this.remember(effect);
        node.once(AudioSource.EventType.ENDED, clear);
        source.clip = clip;
        source.play();
    }
}
