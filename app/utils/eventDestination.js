import { eventPath } from '../lib/eventDiscovery.js';
import { platformEventUrl } from '../lib/publicEvent.js';

// Keep exported entries useful even before a registration platform lists the race.
export function eventDestination(event) {
    return platformEventUrl(event.link) || 'https://www.cyclingcalendar.pt' + eventPath(event);
}
