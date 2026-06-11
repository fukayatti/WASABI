use serde::{Deserialize, Serialize};

// The generic request header structure.
// Developers can easily add other metadata parameters here without modifying the binary format!
#[derive(Deserialize)]
struct RequestHeader {
    func: String,
    filter_type: Option<u32>,
    param: Option<f32>,
}

// The generic response header structure.
#[derive(Serialize)]
struct ResponseHeader {
    success: bool,
    error: Option<String>,
}

#[no_mangle]
pub extern "C" fn alloc(size: usize) -> *mut u8 {
    let mut buf = Vec::with_capacity(size);
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf); // Retain memory in WASM heap
    ptr
}

#[no_mangle]
pub unsafe extern "C" fn dealloc(ptr: *mut u8, size: usize) {
    let _ = Vec::from_raw_parts(ptr, size, size); // Reclaims and drops memory
}

// Single entry point for all IPC communications
#[no_mangle]
pub unsafe extern "C" fn wasabi_ipc(ptr: *mut u8, len: usize) -> u64 {
    let input = std::slice::from_raw_parts(ptr, len);
    
    // 1. Parse header length (4 bytes)
    if input.len() < 4 {
        return return_error("Payload too small".to_string());
    }
    let header_len = u32::from_le_bytes([input[0], input[1], input[2], input[3]]) as usize;
    
    if input.len() < 4 + header_len {
        return return_error("Malformed header length".to_string());
    }
    
    // 2. Parse JSON header
    let header_json = match std::str::from_utf8(&input[4..4 + header_len]) {
        Ok(s) => s,
        Err(_) => return return_error("Header is not valid UTF-8".to_string()),
    };
    
    let req: RequestHeader = match serde_json::from_str(header_json) {
        Ok(r) => r,
        Err(e) => return return_error(format!("Failed to parse JSON header: {}", e)),
    };
    
    // 3. Extract binary payload
    let binary_payload = &input[4 + header_len..];
    
    // 4. Dispatch to developer commands
    let result = match req.func.as_str() {
        "apply_filter" => {
            let filter_type = req.filter_type.unwrap_or(0);
            let param = req.param.unwrap_or(0.0);
            apply_filter(binary_payload, filter_type, param)
        }
        // Developers can add new commands here instantly!
        // "resize" => resize_image(binary_payload, ...),
        _ => Err(format!("Unknown function: {}", req.func)),
    };
    
    // 5. Serialize output [header_len: u32] [json_header] [binary_payload]
    let (resp_header, resp_binary) = match result {
        Ok(bin) => (ResponseHeader { success: true, error: None }, bin),
        Err(e) => (ResponseHeader { success: false, error: Some(e) }, Vec::new()),
    };
    
    let resp_header_bytes = serde_json::to_vec(&resp_header).unwrap();
    let resp_header_len = resp_header_bytes.len() as u32;
    
    let mut output = Vec::with_capacity(4 + resp_header_bytes.len() + resp_binary.len());
    output.extend_from_slice(&resp_header_len.to_le_bytes());
    output.extend(&resp_header_bytes);
    output.extend(&resp_binary);
    
    let out_len = output.len();
    let out_ptr = output.as_ptr() as u64;
    std::mem::forget(output); // pass ownership to host
    
    (out_ptr << 32) | (out_len as u64)
}

fn return_error(msg: String) -> u64 {
    let resp_header = ResponseHeader { success: false, error: Some(msg) };
    let resp_header_bytes = serde_json::to_vec(&resp_header).unwrap();
    let resp_header_len = resp_header_bytes.len() as u32;
    
    let mut output = Vec::with_capacity(4 + resp_header_bytes.len());
    output.extend_from_slice(&resp_header_len.to_le_bytes());
    output.extend(&resp_header_bytes);
    
    let out_len = output.len();
    let out_ptr = output.as_ptr() as u64;
    std::mem::forget(output);
    
    (out_ptr << 32) | (out_len as u64)
}

fn apply_filter(input: &[u8], filter_type: u32, param: f32) -> Result<Vec<u8>, String> {
    if input.len() < 8 {
        return Err("Input buffer too small".to_string());
    }
    
    // Header format: Width (4 bytes), Height (4 bytes)
    let width = u32::from_le_bytes([input[0], input[1], input[2], input[3]]) as usize;
    let height = u32::from_le_bytes([input[4], input[5], input[6], input[7]]) as usize;
    let pixels_len = width * height * 4;
    
    if input.len() < 8 + pixels_len {
        return Err("Input pixels length mismatch".to_string());
    }
    
    let pixels = &input[8..8 + pixels_len];
    let mut output_pixels = pixels.to_vec();
    
    match filter_type {
        0 => { // Greyscale
            for chunk in output_pixels.chunks_exact_mut(4) {
                let r = chunk[0] as f32;
                let g = chunk[1] as f32;
                let b = chunk[2] as f32;
                let gray = (0.299 * r + 0.587 * g + 0.114 * b).clamp(0.0, 255.0) as u8;
                chunk[0] = gray;
                chunk[1] = gray;
                chunk[2] = gray;
            }
        }
        1 => { // Brightness
            let shift = param;
            for chunk in output_pixels.chunks_exact_mut(4) {
                let r = chunk[0] as f32 + shift;
                let g = chunk[1] as f32 + shift;
                let b = chunk[2] as f32 + shift;
                chunk[0] = r.clamp(0.0, 255.0) as u8;
                chunk[1] = g.clamp(0.0, 255.0) as u8;
                chunk[2] = b.clamp(0.0, 255.0) as u8;
            }
        }
        2 => { // Invert
            for chunk in output_pixels.chunks_exact_mut(4) {
                chunk[0] = 255 - chunk[0];
                chunk[1] = 255 - chunk[1];
                chunk[2] = 255 - chunk[2];
            }
        }
        3 => { // Threshold
            let thresh = param;
            for chunk in output_pixels.chunks_exact_mut(4) {
                let gray = 0.299 * chunk[0] as f32 + 0.587 * chunk[1] as f32 + 0.114 * chunk[2] as f32;
                let val = if gray >= thresh { 255 } else { 0 };
                chunk[0] = val;
                chunk[1] = val;
                chunk[2] = val;
            }
        }
        4 => { // Sepia
            for chunk in output_pixels.chunks_exact_mut(4) {
                let r = chunk[0] as f32;
                let g = chunk[1] as f32;
                let b = chunk[2] as f32;
                let tr = 0.393 * r + 0.769 * g + 0.189 * b;
                let tg = 0.349 * r + 0.686 * g + 0.168 * b;
                let tb = 0.272 * r + 0.534 * g + 0.131 * b;
                chunk[0] = tr.clamp(0.0, 255.0) as u8;
                chunk[1] = tg.clamp(0.0, 255.0) as u8;
                chunk[2] = tb.clamp(0.0, 255.0) as u8;
            }
        }
        _ => return Err(format!("Unsupported filter type: {}", filter_type)),
    }
    
    // Construct return buffer: [width (4B), height (4B), output_pixels]
    let mut result = Vec::with_capacity(8 + pixels_len);
    result.extend_from_slice(&(width as u32).to_le_bytes());
    result.extend_from_slice(&(height as u32).to_le_bytes());
    result.extend(&output_pixels);
    Ok(result)
}
