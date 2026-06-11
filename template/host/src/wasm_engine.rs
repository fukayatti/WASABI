use anyhow::{anyhow, Result};
use wasmtime::*;
use wasmtime_wasi::p1::{self, WasiP1Ctx};
use wasmtime_wasi::WasiCtxBuilder;

pub struct WasmEngine {
    store: Store<WasiP1Ctx>,
    memory: Memory,
    alloc_fn: TypedFunc<u32, u32>,
    dealloc_fn: TypedFunc<(u32, u32), ()>,
    ipc_fn: TypedFunc<(u32, u32), u64>,
}

impl WasmEngine {
    pub fn new(wasm_bytes: &[u8]) -> Result<Self> {
        let engine = Engine::default();
        let module = Module::new(&engine, wasm_bytes)?;
        
        // 1. Setup WASI Preview 1 context
        let wasi_ctx = WasiCtxBuilder::new()
            .inherit_stdio()
            .inherit_args()
            .build_p1();
            
        let mut store = Store::new(&engine, wasi_ctx);
        
        // 2. Setup Linker and link WASIp1 host functions
        let mut linker: Linker<WasiP1Ctx> = Linker::new(&engine);
        p1::add_to_linker_sync(&mut linker, |t| t)?;
        
        // 3. Instantiate the module using the linker
        let instance = linker.instantiate(&mut store, &module)?;
        
        // 4. Retrieve Wasm exports
        let memory = instance
            .get_memory(&mut store, "memory")
            .ok_or_else(|| anyhow!("failed to get exported memory"))?;
            
        let alloc_fn = instance.get_typed_func::<u32, u32>(&mut store, "alloc")?;
        let dealloc_fn = instance.get_typed_func::<(u32, u32), ()>(&mut store, "dealloc")?;
        let ipc_fn = instance.get_typed_func::<(u32, u32), u64>(&mut store, "wasabi_ipc")?;
        
        Ok(Self {
            store,
            memory,
            alloc_fn,
            dealloc_fn,
            ipc_fn,
        })
    }
    
    pub fn run_ipc(&mut self, payload: &[u8]) -> Result<Vec<u8>> {
        let payload_len = payload.len() as u32;
        
        // 1. Allocate buffer in WASM memory
        let guest_input_ptr = self.alloc_fn.call(&mut self.store, payload_len)?;
        
        // 2. Copy host input buffer to guest memory
        self.memory.write(&mut self.store, guest_input_ptr as usize, payload)?;
        
        // 3. Invoke the unified wasabi_ipc function in WASM
        let res_val = self.ipc_fn.call(
            &mut self.store,
            (guest_input_ptr, payload_len),
        )?;
        
        // 4. Decode returning pointer and length (64-bit packed value: [32-bit ptr | 32-bit len])
        let guest_output_ptr = (res_val >> 32) as u32;
        let output_len = (res_val & 0xFFFFFFFF) as u32;
        
        // 5. Read output from guest memory
        let mut output = vec![0u8; output_len as usize];
        self.memory.read(&self.store, guest_output_ptr as usize, &mut output)?;
        
        // 6. Clean up memory allocations on guest side
        self.dealloc_fn.call(&mut self.store, (guest_input_ptr, payload_len))?;
        self.dealloc_fn.call(&mut self.store, (guest_output_ptr, output_len))?;
        
        Ok(output)
    }
}
