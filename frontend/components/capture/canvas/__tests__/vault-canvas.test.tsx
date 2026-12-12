jest.mock('@/components/entries/entry-audio-view', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-video', () => ({ VideoView: () => null }));
jest.mock('@/components/entries/entry-video-view', () => ({ __esModule: true, default: () => null }));
import { render } from "@testing-library/react-native";
import VaultCanvas from "@/components/capture/canvas/vault-canvas";
import { MediaType } from "@/types/media";
import { RenderedMediaCanvasItem } from "@/types/capture";

jest.mock('@/components/entries/entry-video-view', () => () => null);
jest.mock('@/components/entries/entry-audio-view', () => () => null);
jest.mock('expo-video', () => ({ VideoView: () => null }));

describe("Vault Canvas Tests", () => {
    test('renders a photo even when a legacy attachment has no transforms', () => {
        const items = [{ id: 'legacy-text', type: 'text', text: 'Memory' }] as unknown as RenderedMediaCanvasItem[];
        const screen = render(<VaultCanvas uri="file://memory.jpg" items={items} type="photo" />);
        expect(screen.getByTestId('vault-canvas-image')).toBeTruthy();
    });
    test("renders only image when there are no canvas items", () => {
        const expectedTestId = "vault-canvas-image";

        const uri = "test-uri";
        const items: RenderedMediaCanvasItem[] = [];
        const type: MediaType = "photo";
        const { getByTestId } = render(<VaultCanvas uri={uri} items={items} type={type} />);
        expect(getByTestId(expectedTestId)).toBeTruthy();
    
    })
})
