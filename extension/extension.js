import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {StatusClient} from './client.js';
import {Prompt} from './prompt.js';

export default class Gnopasskey extends Extension {
    enable() {
        this._prompt = new Prompt();
        this._client = new StatusClient(m => this._handle(m), () => this._prompt?.hide());
    }

    disable() {
        this._client.destroy();
        this._client = null;
        this._prompt.hide();
        this._prompt = null;
    }

    _handle(message) {
        switch (message?.type) {
        case 'hello':
            // A request that began before we connected: its age is unknown.
            if (message.state?.prompt)
                this._prompt.show(message.state.prompt, {countdown: false});
            else
                this._prompt.hide();
            break;
        case 'prompt':
            if (message.prompt)
                this._prompt.show(message.prompt);
            break;
        case 'prompt-end':
            this._prompt.finish(message.id, message.result);
            break;
        }
    }
}
