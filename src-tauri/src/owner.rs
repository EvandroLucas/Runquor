use windows_sys::Win32::{
    Foundation::{CloseHandle, HANDLE, WAIT_OBJECT_0},
    System::Threading::{OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE},
};

// Keeping a real process handle also avoids confusing a recycled PID with the owner.
pub struct Owner(isize);
impl Owner {
    pub fn open(pid: u32) -> Result<Self, String> {
        let handle = unsafe { OpenProcess(PROCESS_SYNCHRONIZE, 0, pid) };
        if handle.is_null() {
            return Err(format!(
                "Não foi possível acompanhar o processo dono: {}",
                std::io::Error::last_os_error()
            ));
        }
        Ok(Self(handle as isize))
    }
    pub fn exited(&self) -> bool {
        unsafe { WaitForSingleObject(self.0 as HANDLE, 0) == WAIT_OBJECT_0 }
    }
}
impl Drop for Owner {
    fn drop(&mut self) {
        unsafe {
            CloseHandle(self.0 as HANDLE);
        }
    }
}
