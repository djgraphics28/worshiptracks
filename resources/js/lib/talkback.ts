/**
 * Talkback: the leader holds Talk, and every phone following Live hears the leader in its
 * earphones, on top of the in-ear mix.
 *
 * The leader's browser sends its microphone straight to each phone over the Wi-Fi (WebRTC), with
 * no internet needed. The two find each other through the app, which passes their connection
 * messages along (/live/signals). Browsers allow the microphone only on https pages and on
 * localhost, so the leader talks from the computer running the app, or from its https address.
 */
import { useSyncExternalStore } from 'react';
import { post } from '@/lib/http';
import { conductor, device } from '@/lib/live';
import { faderGain } from '@/lib/multitrack';

/** A connection message between the leader's browser and a phone. */
type Signal =
    | { type: 'hello' }
    | { type: 'ready' }
    | { type: 'offer'; id: number; sdp: string }
    | { type: 'answer'; id: number; sdp: string }
    | { type: 'bye' };

/** No STUN or TURN servers: the band shares one Wi-Fi, which may have no internet. */
const CONNECTION: RTCConfiguration = { iceServers: [] };
/** How long a device looks for its network addresses before sending the ones it found. */
const GATHERING_MS = 2000;
/** How long a phone waits for the leader's browser to answer before asking again. */
const ANSWER_MS = 15_000;
/** How often a phone that isn't connected asks again, in case a message was lost. */
const RETRY_MS = 30_000;
/** How long a relay waits before asking the app again after an error page, such as during a restart. */
const REOPEN_MS = 3000;
const LEVEL_KEY = 'worshiptracks.talkLevel';

/**
 * The app's relay for one device's connection messages. `joined` runs each time the relay
 * (re)connects: messages sent while it was away are lost, so both sides ask again then.
 */
class Relay {
    private source: EventSource;
    private reopening: ReturnType<typeof setTimeout> | null = null;
    private closed = false;

    constructor(
        readonly peer: string,
        private readonly receive: (from: string, signal: Signal) => void,
        private readonly joined: () => void,
    ) {
        this.source = this.open();
    }

    send(to: string, signal: Signal) {
        return post('/live/signals', { from: this.peer, to, data: signal });
    }

    close() {
        this.closed = true;
        if (this.reopening) clearTimeout(this.reopening);
        this.source.close();
    }

    private open() {
        const source = new EventSource(`/live/signals?peer=${encodeURIComponent(this.peer)}`);
        source.addEventListener('joined', () => this.joined());
        source.addEventListener('signal', (event) => {
            const { from, data } = JSON.parse((event as MessageEvent<string>).data) as { from: string; data: Signal };
            this.receive(from, data);
        });
        // Browsers retry a dropped connection themselves, but give up for good after an error page.
        source.addEventListener('error', () => {
            if (source.readyState !== EventSource.CLOSED || this.closed || this.reopening) return;
            this.reopening = setTimeout(() => {
                this.reopening = null;
                if (!this.closed) this.source = this.open();
            }, REOPEN_MS);
        });
        return source;
    }
}

/**
 * A connection description as sent. The app trims the text it passes along, and browsers refuse a
 * description whose last line has no line break.
 */
function described(type: RTCSdpType, sdp: string): RTCSessionDescriptionInit {
    return { type, sdp: sdp.endsWith('\n') ? sdp : `${sdp}\r\n` };
}

/**
 * Asks the leader's browser for the voice in 10 ms packets instead of 20, so each word leaves
 * sooner, and to send next to nothing while the leader is silent (Opus DTX), sparing the Wi-Fi.
 */
function quickVoice(sdp: string) {
    const opus = /a=rtpmap:(\d+) opus\/48000/i.exec(sdp)?.[1];
    const quick = opus
        ? sdp.replace(new RegExp(`a=fmtp:${opus} [^\r\n]*`), (line) =>
              line.includes('usedtx') ? line : `${line};usedtx=1`,
          )
        : sdp;
    const audio = quick.indexOf('m=audio');
    if (audio < 0 || quick.includes('a=ptime:')) return quick;
    const next = quick.indexOf('\r\nm=', audio);
    const end = next < 0 ? quick.length : next + 2;
    return `${quick.slice(0, end)}a=ptime:10\r\n${quick.slice(end)}`;
}

/** Whether pages may set a sound's volume. iPhones and iPads leave it to the volume buttons. */
function volumeSettable() {
    const probe = new Audio();
    probe.volume = 0.5;
    return probe.volume === 0.5;
}

/** Waits until a connection knows its network addresses, so one message carries them all. */
function gathered(connection: RTCPeerConnection) {
    if (connection.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, GATHERING_MS);
        connection.addEventListener('icegatheringstatechange', () => {
            if (connection.iceGatheringState !== 'complete') return;
            clearTimeout(timer);
            resolve();
        });
    });
}

/** Whether this page may use the microphone: browsers allow it only on https and localhost. */
export function canTalk() {
    return window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;
}

/** This page on this computer's own address, where browsers allow the microphone over http. */
export function localhostAddress() {
    const port = window.location.port ? `:${window.location.port}` : '';
    return `http://localhost${port}${window.location.pathname}`;
}

export type TalkbackStatus = 'off' | 'starting' | 'on' | 'blocked';

interface Phone {
    connection: RTCPeerConnection;
    channel: RTCDataChannel | null;
}

/** The leader's side: the microphone, sent to every phone that asks for it while talkback is on. */
class Talkback {
    status: TalkbackStatus = 'off';
    talking = false;
    /** How many phones hear the leader. */
    heard = 0;
    version = 0;
    private microphone: MediaStreamTrack | null = null;
    private relay: Relay | null = null;
    private readonly phones = new Map<string, Phone>();
    private readonly listeners = new Set<() => void>();

    subscribe = (listener: () => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    /** Opens the microphone, silent until the leader talks, and lets the phones connect to it. */
    async start() {
        if (this.status === 'starting' || this.status === 'on') return;
        this.status = 'starting';
        this.changed();
        let stream: MediaStream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({
                audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            });
        } catch {
            this.status = 'blocked';
            this.changed();
            return;
        }
        const [microphone] = stream.getAudioTracks();
        if (this.status !== 'starting' || !conductor.leading || !microphone) {
            stream.getTracks().forEach((track) => track.stop());
            if (this.status === 'starting') {
                this.status = 'off';
                this.changed();
            }
            return;
        }
        microphone.enabled = false;
        microphone.addEventListener('ended', () => this.stop());
        this.microphone = microphone;

        // Phones still waiting connect now; connected phones no longer listen to the relay.
        this.relay = new Relay(
            device,
            (from, signal) => void this.receive(from, signal),
            () => void this.relay?.send('*', { type: 'ready' }),
        );
        this.status = 'on';
        this.changed();
    }

    /** Lets the phones hear the microphone, or silences it. */
    talk(on: boolean) {
        if (!this.microphone || this.talking === on) return;
        this.talking = on;
        this.microphone.enabled = on;
        for (const phone of this.phones.values()) tell(phone, on);
        this.changed();
    }

    stop() {
        if (this.status === 'off') return;
        if (this.relay) void this.relay.send('*', { type: 'bye' });
        this.relay?.close();
        this.relay = null;
        for (const phone of this.phones.values()) phone.connection.close();
        this.phones.clear();
        this.microphone?.stop();
        this.microphone = null;
        this.talking = false;
        this.heard = 0;
        this.status = 'off';
        this.changed();
    }

    private async receive(from: string, signal: Signal) {
        if (signal.type === 'hello') await this.relay?.send(from, { type: 'ready' });
        else if (signal.type === 'offer') await this.answer(from, signal);
        else if (signal.type === 'bye') this.hangUp(from);
    }

    /** Sends the microphone to a phone that asked for it. */
    private async answer(from: string, offer: { id: number; sdp: string }) {
        const microphone = this.microphone;
        if (!microphone) return;
        this.hangUp(from);
        const connection = new RTCPeerConnection(CONNECTION);
        const phone: Phone = { connection, channel: null };
        this.phones.set(from, phone);
        connection.addEventListener('datachannel', ({ channel }) => {
            phone.channel = channel;
            channel.addEventListener('open', () => tell(phone, this.talking));
            channel.addEventListener('close', () => {
                if (this.phones.get(from) === phone) this.hangUp(from);
            });
        });
        connection.addEventListener('connectionstatechange', () => {
            const state = connection.connectionState;
            if ((state === 'failed' || state === 'closed') && this.phones.get(from) === phone) this.hangUp(from);
            else this.count();
        });

        try {
            await connection.setRemoteDescription(described('offer', offer.sdp));
            const transceiver = connection
                .getTransceivers()
                .find((candidate) => candidate.receiver.track.kind === 'audio');
            if (!transceiver) throw new Error('The phone asked for no sound.');
            await transceiver.sender.replaceTrack(microphone);
            transceiver.direction = 'sendonly';
            await connection.setLocalDescription(await connection.createAnswer());
            await gathered(connection);
        } catch {
            if (this.phones.get(from) === phone) this.hangUp(from);
            return;
        }
        const answer = connection.localDescription;
        if (this.phones.get(from) !== phone || !answer) return;
        await this.relay?.send(from, { type: 'answer', id: offer.id, sdp: answer.sdp });
    }

    private hangUp(peer: string) {
        const phone = this.phones.get(peer);
        if (!phone) return;
        this.phones.delete(peer);
        phone.connection.close();
        this.count();
    }

    private count() {
        let heard = 0;
        for (const phone of this.phones.values()) {
            if (phone.connection.connectionState === 'connected') heard += 1;
        }
        if (heard === this.heard) return;
        this.heard = heard;
        this.changed();
    }

    private changed() {
        this.version += 1;
        for (const listener of this.listeners) listener();
    }
}

/** Tells a phone whether the leader is talking, for its banner. */
function tell(phone: Phone, talking: boolean) {
    if (phone.channel?.readyState === 'open') phone.channel.send(JSON.stringify({ talking }));
}

export const talkback = new Talkback();

conductor.subscribe(() => {
    if (!conductor.leading) talkback.stop();
});
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => talkback.stop());

/** The leader's talkback, for React. */
export function useTalkback() {
    useSyncExternalStore(talkback.subscribe, () => talkback.version);
    return talkback;
}

/** A name for a phone's side of talkback. `crypto.randomUUID` is missing on http pages. */
function phoneName() {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    return `phone-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

/** The member's talkback level, from 0 to 100, kept on this phone. */
export function savedTalkLevel() {
    const saved = localStorage.getItem(LEVEL_KEY);
    return saved === null ? 80 : Math.min(100, Math.max(0, Number(saved) || 0));
}

export function saveTalkLevel(level: number) {
    localStorage.setItem(LEVEL_KEY, String(level));
}

/**
 * A phone's side: connects to the leader's talkback whenever it is on, and plays the leader's
 * voice through the phone's audio at the member's own talk level, whatever the in-ear mix is.
 */
export class TalkbackReceiver {
    /** Whether the leader is talking now. */
    talking = false;
    /** Whether this phone hears the leader's talkback. */
    connected = false;
    private readonly peer = phoneName();
    private leader: string | null = null;
    private relay: Relay | null = null;
    private connection: RTCPeerConnection | null = null;
    private call = 0;
    private calledAt = 0;
    private player: HTMLAudioElement | null = null;
    private source: MediaStreamAudioSourceNode | null = null;
    private readonly volume: GainNode;
    private listening = false;
    private retry: ReturnType<typeof setInterval> | null = null;

    constructor(
        private readonly context: AudioContext,
        private readonly changed: () => void,
    ) {
        this.volume = context.createGain();
    }

    /** Plays the leader's voice into this phone's audio while connected. */
    start() {
        if (this.retry) return;
        this.volume.connect(this.context.destination);
        this.retry = setInterval(() => this.check(), RETRY_MS);
    }

    stop() {
        if (!this.retry) return;
        clearInterval(this.retry);
        this.retry = null;
        this.leader = null;
        this.close();
        this.quiet();
        this.volume.disconnect();
    }

    /** Connects to the device leading Live, which has the microphone. */
    follow(leader: string | null) {
        if (leader === this.leader) return;
        this.leader = leader;
        this.hangUp();
    }

    setLevel(level: number) {
        this.volume.gain.value = faderGain(level);
        this.tune();
    }

    /** The voice plays only while the member listens, like the rest of their mix. */
    setListening(listening: boolean) {
        this.listening = listening;
        this.tune();
        if (listening && this.player && !this.source) void this.player.play().catch(() => undefined);
    }

    private async receive(from: string, signal: Signal) {
        if (from !== this.leader) return;
        if (signal.type === 'ready') {
            await this.dial();
        } else if (signal.type === 'answer' && signal.id === this.call && this.connection) {
            await this.connection.setRemoteDescription(described('answer', signal.sdp)).catch(() => this.hangUp());
        } else if (signal.type === 'bye') {
            this.hangUp();
        }
    }

    /** Asks the leader's browser for its microphone. */
    private async dial() {
        const relay = this.relay;
        const leader = this.leader;
        if (!relay || !leader) return;
        this.close();
        const call = ++this.call;
        const connection = new RTCPeerConnection(CONNECTION);
        this.connection = connection;
        this.calledAt = Date.now();
        connection.addTransceiver('audio', { direction: 'recvonly' });
        const channel = connection.createDataChannel('talk');
        channel.addEventListener('message', (event: MessageEvent<string>) => {
            this.talking = !!(JSON.parse(event.data) as { talking?: boolean }).talking;
            this.changed();
        });
        channel.addEventListener('close', () => {
            if (this.connection === connection) this.hangUp();
        });
        connection.addEventListener('track', ({ track }) => this.play(new MediaStream([track])));
        connection.addEventListener('connectionstatechange', () => {
            if (this.connection !== connection) return;
            if (connection.connectionState === 'failed') {
                this.hangUp();
                return;
            }
            const connected = connection.connectionState === 'connected';
            if (connected === this.connected) return;
            this.connected = connected;
            // Connected, the leader's browser and this phone talk directly: the relay can rest.
            if (connected) this.quiet();
            this.changed();
        });

        try {
            await connection.setLocalDescription(await connection.createOffer());
            await gathered(connection);
        } catch {
            if (this.connection === connection) this.hangUp();
            return;
        }
        const offer = connection.localDescription;
        if (this.connection !== connection || !offer) return;
        await relay.send(leader, { type: 'offer', id: call, sdp: quickVoice(offer.sdp) });
    }

    /**
     * Browsers play a call's sound through their quickest audio path, so the voice plays straight
     * from the call. iPhones don't let a page set its volume: there it goes through the mix's audio,
     * which is slower but keeps the member's talk level.
     */
    private play(stream: MediaStream) {
        this.source?.disconnect();
        this.source = null;
        if (this.player) this.player.srcObject = null;
        const player = new Audio();
        player.srcObject = stream;
        this.player = player;
        if (!volumeSettable()) {
            // Chrome hands a call's sound to the audio graph only while a media element plays it too.
            player.muted = true;
            try {
                this.source = this.context.createMediaStreamSource(stream);
                this.source.connect(this.volume);
            } catch {
                this.source = null;
            }
        }
        this.tune();
        void player.play().catch(() => undefined);
    }

    /** The voice played straight from the call: at the member's talk level, while they listen. */
    private tune() {
        if (!this.player || this.source) return;
        this.player.volume = Math.min(1, this.volume.gain.value);
        this.player.muted = !this.listening;
    }

    private close() {
        this.connection?.close();
        this.connection = null;
        this.source?.disconnect();
        this.source = null;
        if (this.player) this.player.srcObject = null;
        this.player = null;
        if (!this.connected && !this.talking) return;
        this.connected = false;
        this.talking = false;
        this.changed();
    }

    /** Ends the call and waits for the leader's talkback, asking for it again. */
    private hangUp() {
        this.close();
        if (!this.leader) this.quiet();
        else if (this.relay) this.hello();
        else this.listen();
    }

    private listen() {
        if (this.relay || !this.leader) return;
        // A call still waiting for its answer may have lost it while the relay was away.
        this.relay = new Relay(
            this.peer,
            (from, signal) => void this.receive(from, signal),
            () => (this.connection && !this.connected ? void this.dial() : this.hello()),
        );
    }

    private quiet() {
        this.relay?.close();
        this.relay = null;
    }

    private hello() {
        if (this.leader && this.relay && !this.connection) void this.relay.send(this.leader, { type: 'hello' });
    }

    private check() {
        if (this.connection && !this.connected && Date.now() - this.calledAt > ANSWER_MS) this.hangUp();
        else this.hello();
    }
}
